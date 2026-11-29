import { derive } from '../derive/derive';
import { internalLinks, resolvePins } from '../derive/pins';
import { UnionFind } from '../derive/union-find';
import { type PinRole, resolvePart } from '../library/parts';
import { holeAt, holeIndex, isOnBoard } from '../model/board';
import type { DerivedModel } from '../model/derived';
import type { Board, BoardDocument, Cut } from '../model/document';
import { type GridPos, holeKey, samePos } from '../model/grid';
import { overlappingBodies } from './collision';
import { HINT_LEVEL, type LayoutHint } from './hints';
import { icRowsShorted } from './ic-cuts';

/*
 * Layout checks beyond hard conflicts: typical mistakes and waste that the
 * model can detect. Pure functions returning codes; texts live in the app.
 */

type PinKey = string;
const pinKey = (componentId: string, pinId: string): PinKey => `${componentId}\u0000${pinId}`;

/** Net id of every pin on the board. */
function netOfPins(model: DerivedModel): Map<PinKey, number> {
  const map = new Map<PinKey, number>();
  for (const net of model.nets) {
    for (const p of net.pins) {
      map.set(pinKey(p.componentId, p.pinId), net.id);
    }
  }
  return map;
}

/** Two-pin parts (resistors, diodes …) whose two pins are on the same net. */
export function pinsShortedToThemselves(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const nets = netOfPins(model);
  const hints: LayoutHint[] = [];
  for (const c of doc.components) {
    const [a, b] = c.pins;
    if (c.pins.length !== 2 || !a || !b) {
      continue;
    }
    const na = nets.get(pinKey(c.id, a.id));
    if (na !== undefined && na === nets.get(pinKey(c.id, b.id))) {
      hints.push({ kind: 'pin-shorted-to-itself', componentId: c.id, pinIds: [a.id, b.id] });
    }
  }
  return hints;
}

const opposite: Partial<Record<PinRole, readonly PinRole[]>> = {
  gnd: ['supply'],
  supply: ['gnd'],
};

/**
 * Parts with a known pinout whose GND or supply pin shares a net with a pin
 * of the opposite power role (of any part) or with one of its own outputs:
 * typically an IC or regulator inserted the wrong way round.
 */
export function icsPossiblyRotated(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const nets = netOfPins(model);
  const roles = new Map<PinKey, PinRole>();
  const parts = doc.components.map((c) => ({ c, part: resolvePart(c).part }));
  for (const { c, part } of parts) {
    for (const pin of part?.pins ?? []) {
      if (pin.role) {
        roles.set(pinKey(c.id, pin.id), pin.role);
      }
    }
  }
  const rolesOnNet = new Map<number, { key: PinKey; role: PinRole; componentId: string }[]>();
  for (const [key, role] of roles) {
    const net = nets.get(key);
    if (net === undefined) {
      continue;
    }
    const list = rolesOnNet.get(net) ?? [];
    list.push({ key, role, componentId: key.split('\u0000')[0] ?? '' });
    rolesOnNet.set(net, list);
  }

  const hints: LayoutHint[] = [];
  for (const { c, part } of parts) {
    if (!part) {
      continue;
    }
    const bad: string[] = [];
    for (const pin of part.pins) {
      const clash = opposite[pin.role ?? 'passive'];
      const net = nets.get(pinKey(c.id, pin.id));
      if (!clash || net === undefined) {
        continue;
      }
      const others = rolesOnNet.get(net) ?? [];
      const hit = others.some(
        (o) =>
          o.key !== pinKey(c.id, pin.id) &&
          (clash.includes(o.role) || (o.componentId === c.id && o.role === 'out')),
      );
      if (hit) {
        bad.push(pin.id);
      }
    }
    if (bad.length > 0) {
      hints.push({ kind: 'ic-possibly-rotated', componentId: c.id, pinIds: bad });
    }
  }
  return hints;
}

/** Cut and copper state of every hole, indexed like `holeIndex`. */
interface Copper {
  /** Number of drill cuts per hole (duplicates are possible in loaded files). */
  readonly drilled: Uint8Array;
  /** Number of gap cuts after each hole. */
  readonly gapAfter: Uint8Array;
  /** Holes joined by copper strips only (no wires). */
  readonly strips: UnionFind;
}

function copperOf(doc: BoardDocument): Copper {
  const { board } = doc;
  const count = board.cols * board.rows;
  const drilled = new Uint8Array(count);
  const gapAfter = new Uint8Array(count);
  for (const cut of doc.cuts) {
    if (isOnBoard(board, cut.at)) {
      const i = holeIndex(board, cut.at);
      const counts = cut.kind === 'hole' ? drilled : gapAfter;
      counts[i] = Math.min(255, (counts[i] as number) + 1);
    }
  }
  const strips = new UnionFind(count);
  for (let i = 0; i < count; i++) {
    const next = stripNeighbour(board, i, 1);
    if (next !== undefined && !drilled[i] && !gapAfter[i] && !drilled[next]) {
      strips.union(i, next);
    }
  }
  return { drilled, gapAfter, strips };
}

/** Index of the next (`1`) or previous (`-1`) hole along the strip, if on the board. */
function stripNeighbour(board: Board, i: number, step: 1 | -1): number | undefined {
  const pos = holeAt(board, i);
  const next =
    board.stripDirection === 'horizontal'
      ? { col: pos.col + step, row: pos.row }
      : { col: pos.col, row: pos.row + step };
  return isOnBoard(board, next) ? holeIndex(board, next) : undefined;
}

/**
 * Cuts whose removal would not connect any pins that are separate now.
 *
 * Removing one cut only joins the nets around it, so each cut is decided
 * locally: it is redundant unless at least two of the nets it separates
 * contain pins. Linear in the board size, independent of the number of cuts.
 */
export function redundantCuts(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const { board } = doc;
  const { drilled, gapAfter } = copperOf(doc);
  // Cuts under pins are conflicts, not waste.
  const pinHoles = new Set(
    doc.components.flatMap((c) => resolvePins(c).map((p) => holeKey(p.pos))),
  );
  const net = (i: number) => model.netOfHole.get(holeKey(holeAt(board, i)));
  const hasPins = (id: number | undefined) =>
    id !== undefined && (model.nets[id]?.pins.length ?? 0) > 0;
  // Nets that removing the cut joins; it matters only if two of them have pins.
  const joined = (cut: Cut): (number | undefined)[] => {
    if (!isOnBoard(board, cut.at)) {
      return [];
    }
    const i = holeIndex(board, cut.at);
    if (cut.kind === 'gap') {
      const next = stripNeighbour(board, i, 1);
      if (gapAfter[i] !== 1 || next === undefined || drilled[i] || drilled[next]) {
        return [];
      }
      return [net(i), net(next)];
    }
    if (drilled[i] !== 1) {
      return [];
    }
    const nets: (number | undefined)[] = [];
    const next = stripNeighbour(board, i, 1);
    if (next !== undefined && !gapAfter[i] && !drilled[next]) {
      nets.push(net(next));
    }
    const prev = stripNeighbour(board, i, -1);
    if (prev !== undefined && !gapAfter[prev] && !drilled[prev]) {
      nets.push(net(prev));
    }
    for (const wire of doc.wires) {
      const atFrom = samePos(wire.from, cut.at);
      const other = atFrom ? wire.to : wire.from;
      if ((atFrom || samePos(wire.to, cut.at)) && isOnBoard(board, other)) {
        const o = holeIndex(board, other);
        if (!drilled[o]) {
          nets.push(net(o));
        }
      }
    }
    return nets;
  };
  return doc.cuts
    .filter((cut) => !(cut.kind === 'hole' && pinHoles.has(holeKey(cut.at))))
    .filter((cut) => new Set(joined(cut).filter(hasPins)).size < 2)
    .map((cut) => ({ kind: 'redundant-cut' as const, cutId: cut.id }));
}

/**
 * Wires whose ends are already connected without them (e.g. along the same strip).
 *
 * A wire is needed exactly when it is a bridge of the graph whose nodes are
 * copper strip segments and whose edges are the wires, found in one pass.
 */
export function redundantWires(
  doc: BoardDocument,
  model: DerivedModel = derive(doc),
): LayoutHint[] {
  const { board } = doc;
  const { drilled, strips } = copperOf(doc);
  const index = (pos: GridPos) => (isOnBoard(board, pos) ? holeIndex(board, pos) : undefined);
  const node = new Map<number, number>();
  const nodeOf = (hole: number) => {
    const root = strips.find(hole);
    let n = node.get(root);
    if (n === undefined) {
      n = node.size;
      node.set(root, n);
    }
    return n;
  };
  // Wires between undrilled holes are edges; the others connect nothing.
  const edges: (readonly [number, number] | undefined)[] = doc.wires.map((wire) => {
    const a = index(wire.from);
    const b = index(wire.to);
    return a === undefined || b === undefined || drilled[a] || drilled[b]
      ? undefined
      : [nodeOf(a), nodeOf(b)];
  });
  // Connections inside parts (after the wires, so wire indices stay edge indices).
  for (const component of doc.components) {
    for (const [from, to] of internalLinks(component)) {
      const a = index(from);
      const b = index(to);
      if (a !== undefined && b !== undefined) {
        edges.push([nodeOf(a), nodeOf(b)]);
      }
    }
  }
  const bridge = bridges(node.size, edges);
  return doc.wires
    .filter((wire, e) => {
      if (edges[e]) {
        return !bridge.has(e);
      }
      const a = model.netOfHole.get(holeKey(wire.from));
      return a !== undefined && a === model.netOfHole.get(holeKey(wire.to));
    })
    .map((wire) => ({ kind: 'redundant-wire' as const, wireId: wire.id }));
}

/**
 * Indices of the edges that are bridges (their removal disconnects their
 * ends) of an undirected multigraph; `undefined` entries are ignored.
 * Iterative Tarjan, so long chains do not overflow the call stack.
 */
export function bridges(
  nodeCount: number,
  edges: readonly (readonly [number, number] | undefined)[],
): Set<number> {
  const adjacent: { to: number; edge: number }[][] = Array.from({ length: nodeCount }, () => []);
  edges.forEach((e, edge) => {
    if (e) {
      adjacent[e[0]]?.push({ to: e[1], edge });
      adjacent[e[1]]?.push({ to: e[0], edge });
    }
  });
  const order = new Int32Array(nodeCount).fill(-1);
  const low = new Int32Array(nodeCount);
  const result = new Set<number>();
  let time = 0;
  for (let start = 0; start < nodeCount; start++) {
    if (order[start] !== -1) {
      continue;
    }
    order[start] = time;
    low[start] = time++;
    const stack = [{ node: start, via: -1, next: 0 }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1] as (typeof stack)[number];
      const { node: v } = frame;
      const step = adjacent[v]?.[frame.next++];
      if (step) {
        if (step.edge === frame.via) {
          continue;
        }
        if (order[step.to] === -1) {
          order[step.to] = time;
          low[step.to] = time++;
          stack.push({ node: step.to, via: step.edge, next: 0 });
        } else {
          low[v] = Math.min(low[v] as number, order[step.to] as number);
        }
        continue;
      }
      stack.pop();
      const parent = stack[stack.length - 1];
      if (parent) {
        low[parent.node] = Math.min(low[parent.node] as number, low[v] as number);
        if ((low[v] as number) > (order[parent.node] as number)) {
          result.add(frame.via);
        }
      }
    }
  }
  return result;
}

/**
 * All layout hints of a document: warnings first, then infos, each group in
 * a stable order.
 *
 * @param model derived model of `doc`, if already at hand.
 */
export function checkLayout(doc: BoardDocument, model: DerivedModel = derive(doc)): LayoutHint[] {
  const rowsShorted = icRowsShorted(doc);
  // Shorted pin rows already explain a supply/GND clash of the same IC.
  const explained = new Set(rowsShorted.map((h) => h.componentId));
  const hints = [
    ...rowsShorted,
    ...pinsShortedToThemselves(doc, model),
    ...icsPossiblyRotated(doc, model).filter((h) => !explained.has(h.componentId)),
    ...overlappingBodies(doc),
    ...redundantCuts(doc, model),
    ...redundantWires(doc, model),
  ];
  const rank = (h: LayoutHint) => (HINT_LEVEL[h.kind] === 'warning' ? 0 : 1);
  return hints.sort((a, b) => rank(a) - rank(b));
}
