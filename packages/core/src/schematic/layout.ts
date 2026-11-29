import { resolvePins } from '../derive/pins';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument, ComponentInstance } from '../model/document';
import type { Point } from '../model/geometry';
import type { Rotation } from '../model/grid';
import {
  Bounds,
  inflate,
  key,
  onSegment,
  overlaps,
  STEP,
  samePoint,
  segmentHitsRect,
  textRect,
  transformShape,
  translate,
} from './geometry';
import { extractNetlist, type Netlist, type NetlistNet } from './netlist';
import { place, prepare } from './prepare';
import { candidatePaths, detourPaths, manhattan, pathCost, Router } from './router';
import { type Dir, type SchematicShape, type SymbolDef, textWidth } from './symbols';
import type {
  NetLabel,
  PlacedSymbol,
  SchematicLayout,
  SchematicOptions,
  SchematicRect,
  SchematicWire,
} from './types';

/*
 * Automatic schematic layout, derived from the board like the nets.
 *
 * 1. Symbols are placed where their parts sit on the board (scaled up), then
 *    pushed apart until they no longer overlap. The schematic therefore
 *    resembles the board, which makes it easy to find things in both views.
 * 2. Power nets (GND, VCC, …) get a power symbol at every pin instead of wires.
 * 3. Small signal nets are routed with orthogonal wires on the integer grid.
 *    Every candidate path is checked so that it never touches another net;
 *    if no path is found, the pin gets a net label instead.
 * 4. Large nets get net labels at every pin.
 *
 * Correctness does not depend on the heuristics: `schematicConnectivity`
 * recomputes the connections from the geometry, and tests compare them with
 * the netlist.
 */

export type {
  NetLabel,
  PlacedPin,
  PlacedSymbol,
  PlacedText,
  SchematicLayout,
  SchematicOptions,
  SchematicRect,
  SchematicWire,
} from './types';

// --- Layout ----------------------------------------------------------------

/** Derives a schematic from the board. Pure function. */
export function layoutSchematic(
  doc: BoardDocument,
  derived: DerivedModel,
  options: SchematicOptions = {},
): SchematicLayout {
  const maxWired = options.maxWiredPins ?? 6;
  const scale = options.scale ?? 3;
  const netlist = extractNetlist(doc, derived);

  const netOfPin = new Map<string, NetlistNet>();
  for (const net of netlist.nets) {
    for (const n of net.nodes) {
      netOfPin.set(`${n.componentId}\u0000${n.pinId}`, net);
    }
  }

  // --- Place symbols ---
  const prepared = doc.components.map((c) => {
    const sym = netlist.symbols.get(c.id);
    if (!sym) {
      throw new Error(`No symbol for ${c.id}`);
    }
    return prepare(c, sym.symbol, sym.generic);
  });
  const origins = place(prepared, scale, 4);

  const symbols: PlacedSymbol[] = prepared.map((p, i) => {
    const o = origins[i] as Point;
    const move = (q: Point): Point => ({ x: q.x + o.x, y: q.y + o.y });
    return {
      componentId: p.component.id,
      symbolId: p.symbol.id,
      generic: p.generic,
      shapes: p.shapes.map((s) => transformShape(s, move)),
      pins: p.pins.map((pin) => {
        const net = netOfPin.get(`${p.component.id}\u0000${pin.id}`);
        return {
          id: pin.id,
          at: move(pin.at),
          dir: pin.dir,
          ...(net ? { netId: net.id } : {}),
        };
      }),
      texts: p.texts.map((t) => ({ ...t, x: t.x + o.x, y: t.y + o.y })),
      box: translate(p.box, o.x, o.y),
    };
  });

  // --- Reserve pins and stubs ---
  const router = new Router();
  for (const s of symbols) {
    router.obstacles.push(inflate(s.box, 0.4));
  }
  type Stub = { componentId: string; pinId: string; tip: Point; end: Point; dir: Dir };
  const stubsOfNet = new Map<number, Stub[]>();
  const noConnects: SchematicLayout['noConnects'][number][] = [];
  for (const s of symbols) {
    for (const pin of s.pins) {
      if (pin.netId === undefined) {
        router.reserve(pin.at, -1);
        noConnects.push({ componentId: s.componentId, pinId: pin.id, at: pin.at });
        continue;
      }
      const step = STEP[pin.dir];
      const end = { x: pin.at.x + step.x, y: pin.at.y + step.y };
      const list = stubsOfNet.get(pin.netId) ?? [];
      list.push({ componentId: s.componentId, pinId: pin.id, tip: pin.at, end, dir: pin.dir });
      stubsOfNet.set(pin.netId, list);
    }
  }
  for (const [netId, stubs] of stubsOfNet) {
    for (const st of stubs) {
      router.addSeg(netId, st.tip, st.end);
    }
  }

  const labels: NetLabel[] = [];
  const labelRects: SchematicRect[] = [];
  const symbolRects = symbols.flatMap((s) => [
    s.box,
    ...s.texts.map((t) => textRect(t.x, t.y, t.text, t.anchor)),
  ]);
  /** Whether a label area is free of other labels, symbols and wires. */
  const labelFits = (r: SchematicRect) =>
    !labelRects.some((o) => overlaps(o, r)) &&
    !symbolRects.some((o) => overlaps(o, r)) &&
    !router.segs.some((sg) => segmentHitsRect(sg.a, sg.b, r));
  type Placement = { label: NetLabel; path: Point[] };
  /**
   * A free spot for a label of `st`: at the stub end, pointing away from the
   * pin, or else at the end of a short extra wire (sideways, straight on, or
   * sideways with the label still pointing away from the pin).
   */
  const findLabel = (net: NetlistNet, st: Stub, kind: NetLabel['kind']): Placement | undefined => {
    const make = (at: Point, dir: Dir): NetLabel => ({
      netId: net.id,
      name: net.name,
      at,
      dir,
      kind,
    });
    const direct = make(st.end, st.dir);
    if (labelFits(labelRect(direct))) {
      return { label: direct, path: [] };
    }
    const sideways: readonly Dir[] = STEP[st.dir].x === 0 ? ['left', 'right'] : ['up', 'down'];
    // Move the anchor by `k` in direction `move`; the label then points in `dir`.
    const candidates: { move: Dir; k: number; dir: Dir }[] = [];
    for (let k = 1; k <= 3; k++) {
      candidates.push(...sideways.map((move) => ({ move, k, dir: move })));
    }
    for (let k = 1; k <= 3; k++) {
      candidates.push({ move: st.dir, k, dir: st.dir });
    }
    for (let k = 1; k <= 4; k++) {
      candidates.push(...sideways.map((move) => ({ move, k, dir: st.dir })));
    }
    for (const { move, k, dir } of candidates) {
      const at = { x: st.end.x + STEP[move].x * k, y: st.end.y + STEP[move].y * k };
      const label = make(at, dir);
      if (router.pathOk(net.id, [st.end, at]) && labelFits(labelRect(label))) {
        return { label, path: [st.end, at] };
      }
    }
    return undefined;
  };
  const commitLabel = ({ label, path }: Placement) => {
    if (path.length === 2) {
      router.addSeg(label.netId, path[0] as Point, path[1] as Point);
    }
    labels.push(label);
    const rect = labelRect(label);
    labelRects.push(rect);
    // Later wires avoid the label.
    router.obstacles.push(rect);
  };
  /** Label for one stub; as a last resort at the stub end even if it covers something. */
  const labelAt = (net: NetlistNet, st: Stub, kind: NetLabel['kind']) =>
    commitLabel(
      findLabel(net, st, kind) ?? {
        label: { netId: net.id, name: net.name, at: st.end, dir: st.dir, kind },
        path: [],
      },
    );
  /**
   * Labels for all stubs of a net. Stub ends that line up closely (e.g. two
   * neighbouring pins on the same rail) are joined by a wire and share one
   * label, placed at the first member stub where it fits.
   */
  const labelNet = (net: NetlistNet, kind: NetLabel['kind']) => {
    const joinable = (a: Stub, b: Stub) =>
      (a.end.x === b.end.x || a.end.y === b.end.y) &&
      manhattan(a.end, b.end) <= 4 &&
      router.pathOk(net.id, [b.end, a.end]);
    const groups: Stub[][] = [];
    for (const st of stubsOfNet.get(net.id) ?? []) {
      let to: Stub | undefined;
      const group = groups.find((g) => {
        to = g.find((o) => joinable(o, st));
        return to !== undefined;
      });
      if (group && to) {
        router.addSeg(net.id, st.end, to.end);
        group.push(st);
      } else {
        groups.push([st]);
      }
    }
    for (const group of groups) {
      let placement: Placement | undefined;
      for (const st of group) {
        placement = findLabel(net, st, kind);
        if (placement) {
          break;
        }
      }
      if (placement) {
        commitLabel(placement);
      } else {
        labelAt(net, group[0] as Stub, kind);
      }
    }
  };

  // Power symbols and labels of large nets first, so wires avoid them.
  const wired: NetlistNet[] = [];
  for (const net of netlist.nets) {
    if (net.kind !== 'signal') {
      labelNet(net, net.kind);
    } else if (net.nodes.length > maxWired) {
      labelNet(net, 'label');
    } else {
      wired.push(net);
    }
  }
  // Short nets first: they get the direct paths.
  const span = (net: NetlistNet) => {
    const b = new Bounds();
    for (const st of stubsOfNet.get(net.id) ?? []) {
      b.add(st.end.x, st.end.y);
    }
    return b.empty ? 0 : b.maxX - b.minX + b.maxY - b.minY;
  };
  wired.sort((a, b) => span(a) - span(b) || a.id - b.id);

  for (const net of wired) {
    const stubs = [...(stubsOfNet.get(net.id) ?? [])];
    if (stubs.length === 0) {
      continue;
    }
    // Start with the stub closest to the centre of the net.
    const cx = stubs.reduce((s, st) => s + st.end.x, 0) / stubs.length;
    const cy = stubs.reduce((s, st) => s + st.end.y, 0) / stubs.length;
    stubs.sort((a, b) => manhattan(a.end, { x: cx, y: cy }) - manhattan(b.end, { x: cx, y: cy }));
    const first = stubs.shift() as Stub;
    const tree: Point[] = [first.end];
    let labelled = false;
    while (stubs.length > 0) {
      // Nearest remaining stub to the tree.
      let bi = 0;
      let bd = Number.POSITIVE_INFINITY;
      stubs.forEach((st, i) => {
        const d = Math.min(...tree.map((t) => manhattan(st.end, t)));
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      const st = stubs.splice(bi, 1)[0] as Stub;
      const targets = [...tree]
        .sort((a, b) => manhattan(st.end, a) - manhattan(st.end, b))
        .slice(0, 8);
      let best: Point[] | undefined;
      let bestCost = Number.POSITIVE_INFINITY;
      for (const t of targets) {
        for (const path of candidatePaths(st.end, t)) {
          const cost = pathCost(path);
          if (cost < bestCost && router.pathOk(net.id, path)) {
            best = path;
            bestCost = cost;
          }
        }
      }
      if (!best) {
        for (const t of targets.slice(0, 3)) {
          for (const path of detourPaths(st.end, t)) {
            const cost = pathCost(path);
            if (cost < bestCost && router.pathOk(net.id, path)) {
              best = path;
              bestCost = cost;
            }
          }
        }
      }
      if (best) {
        for (let i = 1; i < best.length; i++) {
          router.addSeg(net.id, best[i - 1] as Point, best[i] as Point);
        }
        tree.push(...best);
      } else {
        // No clean path: connect by name instead.
        labelAt(net, st, 'label');
        if (!labelled) {
          labelAt(net, first, 'label');
          labelled = true;
        }
      }
    }
  }

  const wires: SchematicWire[] = router.segs.map((s) => ({ netId: s.netId, from: s.a, to: s.b }));
  const junctions = findJunctions(wires);

  const b = new Bounds();
  for (const s of symbols) {
    b.addRect(s.box);
    for (const t of s.texts) {
      b.addRect(textRect(t.x, t.y, t.text, t.anchor));
    }
  }
  for (const w of wires) {
    b.add(w.from.x, w.from.y).add(w.to.x, w.to.y);
  }
  for (const l of labels) {
    b.addRect(labelRect(l));
  }
  return {
    symbols,
    wires,
    labels,
    junctions,
    noConnects,
    bounds: b.empty ? { x: 0, y: 0, w: 10, h: 10 } : inflate(b.rect(), 2),
    netlist,
  };
}

/** Area covered by a label or power symbol (for routing and bounds). */
export function labelRect(l: NetLabel): SchematicRect {
  const len = l.kind === 'label' ? textWidth(l.name, true) + 1.2 : 2.2;
  const across = l.kind === 'label' ? 0.6 : 0.9;
  const s = STEP[l.dir];
  const x1 = l.at.x + s.x * len;
  const y1 = l.at.y + s.y * len;
  const r =
    s.x !== 0
      ? { x: Math.min(l.at.x, x1), y: l.at.y - across, w: len, h: 2 * across }
      : { x: l.at.x - across, y: Math.min(l.at.y, y1), w: 2 * across, h: len };
  // Keep the anchor itself outside, so the label does not block its own stub.
  return s.x > 0
    ? { ...r, x: r.x + 0.2, w: r.w - 0.2 }
    : s.x < 0
      ? { ...r, w: r.w - 0.2 }
      : s.y > 0
        ? { ...r, y: r.y + 0.2, h: r.h - 0.2 }
        : { ...r, h: r.h - 0.2 };
}

/** Points where three or more wire ends or a wire end and a passing wire of one net meet. */
function findJunctions(wires: readonly SchematicWire[]): SchematicLayout['junctions'] {
  const degree = new Map<string, { netId: number; at: Point; n: number }>();
  const bump = (netId: number, at: Point, n: number) => {
    const k = `${netId}|${key(at)}`;
    const e = degree.get(k);
    if (e) {
      e.n += n;
    } else {
      degree.set(k, { netId, at, n });
    }
  };
  for (const w of wires) {
    bump(w.netId, w.from, 1);
    bump(w.netId, w.to, 1);
  }
  // Wire ends on the inside of another wire of the same net (T junctions).
  for (const e of [...degree.values()]) {
    for (const w of wires) {
      if (
        w.netId === e.netId &&
        onSegment(e.at, w.from, w.to) &&
        !samePoint(e.at, w.from) &&
        !samePoint(e.at, w.to)
      ) {
        e.n += 2;
      }
    }
  }
  return [...degree.values()]
    .filter((e) => e.n >= 3)
    .map((e) => ({ netId: e.netId, at: e.at }))
    .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
}

/**
 * Connections as they can be read from the drawing: wires joined at their
 * ends or at T junctions, pins at wire ends, and labels or power symbols with
 * the same name. Returns a group id per pin (`componentId\0pinId`); pins in
 * the same group are connected. Used to verify the layout against the netlist.
 */
export function schematicConnectivity(layout: SchematicLayout): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.has(r) && parent.get(r) !== r) {
      r = parent.get(r) as string;
    }
    if (!parent.has(r)) {
      parent.set(r, r);
    }
    parent.set(k, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent.set(ra, rb);
    }
  };
  const points = new Set<string>();
  for (const w of layout.wires) {
    union(`p:${key(w.from)}`, `p:${key(w.to)}`);
    points.add(key(w.from));
    points.add(key(w.to));
  }
  // T junctions: a wire end lying on another wire.
  for (const w of layout.wires) {
    for (const k of points) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      if (onSegment({ x, y }, w.from, w.to)) {
        union(`p:${k}`, `p:${key(w.from)}`);
      }
    }
  }
  for (const l of layout.labels) {
    union(`p:${key(l.at)}`, `n:${l.name}`);
  }
  const groups = new Map<string, string>();
  for (const s of layout.symbols) {
    for (const pin of s.pins) {
      const id = `${s.componentId}\u0000${pin.id}`;
      const at = `p:${key(pin.at)}`;
      if (points.has(key(pin.at)) || layout.labels.some((l) => samePoint(l.at, pin.at))) {
        union(id, at);
      }
      groups.set(id, find(id));
    }
  }
  return groups;
}
