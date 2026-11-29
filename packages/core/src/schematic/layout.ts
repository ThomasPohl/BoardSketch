import { resolvePins } from '../derive/pins';
import type { Point } from '../edit/hit';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument, ComponentInstance } from '../model/document';
import type { Rotation } from '../model/grid';
import { extractNetlist, type Netlist, type NetlistNet } from './netlist';
import { type Dir, type SchematicShape, type SymbolDef, textWidth } from './symbols';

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

export interface SchematicRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PlacedPin {
  /** Footprint pin id. */
  readonly id: string;
  readonly at: Point;
  readonly dir: Dir;
  /** Derived net id, if the pin is connected to other pins. */
  readonly netId?: number;
}

export interface PlacedText {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly role: 'designator' | 'value';
}

export interface PlacedSymbol {
  readonly componentId: string;
  readonly symbolId: string;
  /** Generic box because the pinout is not known. */
  readonly generic: boolean;
  /** Absolute coordinates. */
  readonly shapes: readonly SchematicShape[];
  readonly pins: readonly PlacedPin[];
  readonly texts: readonly PlacedText[];
  /** Body and pins, without texts. */
  readonly box: SchematicRect;
}

/** One straight, axis-parallel wire segment. */
export interface SchematicWire {
  readonly netId: number;
  readonly from: Point;
  readonly to: Point;
}

/** Net label or power symbol attached at `at`, pointing away from the pin in `dir`. */
export interface NetLabel {
  readonly netId: number;
  readonly name: string;
  readonly at: Point;
  readonly dir: Dir;
  readonly kind: 'gnd' | 'supply' | 'label';
}

export interface SchematicLayout {
  readonly symbols: readonly PlacedSymbol[];
  readonly wires: readonly SchematicWire[];
  readonly labels: readonly NetLabel[];
  readonly junctions: readonly { readonly netId: number; readonly at: Point }[];
  readonly noConnects: readonly {
    readonly componentId: string;
    readonly pinId: string;
    readonly at: Point;
  }[];
  readonly bounds: SchematicRect;
  readonly netlist: Netlist;
}

export interface SchematicOptions {
  /** Signal nets with more pins get labels instead of wires (default 6). */
  readonly maxWiredPins?: number;
  /** Schematic units per board hole for the initial placement (default 3). */
  readonly scale?: number;
}

// --- Geometry helpers ------------------------------------------------------

const DIRS: readonly Dir[] = ['up', 'right', 'down', 'left'];
const STEP: Readonly<Record<Dir, Point>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Rotates clockwise around the origin (y down), like `rotateOffset` on the board. */
function rotatePoint(p: Point, r: Rotation): Point {
  switch (r) {
    case 0:
      return p;
    case 90:
      return { x: 0 - p.y, y: p.x };
    case 180:
      return { x: 0 - p.x, y: 0 - p.y };
    case 270:
      return { x: p.y, y: 0 - p.x };
  }
}

function rotateDir(d: Dir, r: Rotation): Dir {
  return DIRS[(DIRS.indexOf(d) + r / 90) % 4] as Dir;
}

function transformShape(s: SchematicShape, f: (p: Point) => Point): SchematicShape {
  switch (s.kind) {
    case 'line': {
      const a = f({ x: s.x1, y: s.y1 });
      const b = f({ x: s.x2, y: s.y2 });
      return { kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case 'rect': {
      const a = f({ x: s.x, y: s.y });
      const b = f({ x: s.x + s.w, y: s.y + s.h });
      return {
        kind: 'rect',
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x),
        h: Math.abs(b.y - a.y),
        ...(s.fill ? { fill: true } : {}),
      };
    }
    case 'circle': {
      const c = f({ x: s.cx, y: s.cy });
      return { kind: 'circle', cx: c.x, cy: c.y, r: s.r };
    }
    case 'poly':
      return { ...s, points: s.points.map(f) };
    case 'text': {
      const p = f({ x: s.x, y: s.y });
      return { ...s, x: p.x, y: p.y };
    }
  }
}

class Bounds {
  minX = Number.POSITIVE_INFINITY;
  minY = Number.POSITIVE_INFINITY;
  maxX = Number.NEGATIVE_INFINITY;
  maxY = Number.NEGATIVE_INFINITY;
  add(x: number, y: number): this {
    this.minX = Math.min(this.minX, x);
    this.minY = Math.min(this.minY, y);
    this.maxX = Math.max(this.maxX, x);
    this.maxY = Math.max(this.maxY, y);
    return this;
  }
  addRect(r: SchematicRect): this {
    return this.add(r.x, r.y).add(r.x + r.w, r.y + r.h);
  }
  get empty(): boolean {
    return this.minX > this.maxX;
  }
  rect(): SchematicRect {
    return this.empty
      ? { x: 0, y: 0, w: 0, h: 0 }
      : { x: this.minX, y: this.minY, w: this.maxX - this.minX, h: this.maxY - this.minY };
  }
}

function addShape(b: Bounds, s: SchematicShape): void {
  switch (s.kind) {
    case 'line':
      b.add(s.x1, s.y1).add(s.x2, s.y2);
      break;
    case 'rect':
      b.add(s.x, s.y).add(s.x + s.w, s.y + s.h);
      break;
    case 'circle':
      b.add(s.cx - s.r, s.cy - s.r).add(s.cx + s.r, s.cy + s.r);
      break;
    case 'poly':
      for (const p of s.points) {
        b.add(p.x, p.y);
      }
      break;
    case 'text':
      b.addRect(textRect(s.x, s.y, s.text, s.anchor, s.small));
      break;
  }
}

function textRect(
  x: number,
  y: number,
  text: string,
  anchor: 'start' | 'middle' | 'end',
  small = false,
): SchematicRect {
  const w = textWidth(text, small);
  const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
  return { x: x0, y: y - 0.5, w, h: 1 };
}

const inflate = (r: SchematicRect, d: number): SchematicRect => ({
  x: r.x - d,
  y: r.y - d,
  w: r.w + 2 * d,
  h: r.h + 2 * d,
});
const translate = (r: SchematicRect, dx: number, dy: number): SchematicRect => ({
  ...r,
  x: r.x + dx,
  y: r.y + dy,
});
const overlaps = (a: SchematicRect, b: SchematicRect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const key = (p: Point) => `${p.x},${p.y}`;
const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/** Whether p lies on the closed axis-parallel segment a–b. */
function onSegment(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x) {
    return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  }
  return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
}

/** Whether two axis-parallel segments share more than isolated crossing points. */
function collinearOverlap(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  if (a1.x === a2.x && b1.x === b2.x && a1.x === b1.x) {
    return (
      Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y)) <=
      Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y))
    );
  }
  if (a1.y === a2.y && b1.y === b2.y && a1.y === b1.y) {
    return (
      Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x)) <=
      Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x))
    );
  }
  return false;
}

/** Whether a segment passes through the open interior of a rectangle. */
function segmentHitsRect(a: Point, b: Point, r: SchematicRect): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y;
}

// --- Symbols ---------------------------------------------------------------

interface Prepared {
  readonly component: ComponentInstance;
  readonly symbol: SymbolDef;
  readonly generic: boolean;
  /** Local coordinates (rotation applied, origin at 0,0). */
  readonly shapes: readonly SchematicShape[];
  readonly pins: readonly { id: string; at: Point; dir: Dir }[];
  readonly texts: readonly PlacedText[];
  readonly box: SchematicRect;
  /** Box plus texts. */
  readonly extent: SchematicRect;
  /** Where the part sits on the board, in board holes. */
  readonly boardCentre: Point;
}

function prepare(component: ComponentInstance, symbol: SymbolDef, generic: boolean): Prepared {
  const r: Rotation = symbol.rotatable ? component.rotation : 0;
  const f = (p: Point) => rotatePoint(p, r);
  const shapes = symbol.shapes.map((s) => transformShape(s, f));
  const pins = symbol.pins.map((p) => ({ id: p.id, at: f(p.at), dir: rotateDir(p.dir, r) }));
  const b = new Bounds();
  for (const s of shapes) {
    addShape(b, s);
  }
  for (const p of pins) {
    b.add(p.at.x, p.at.y);
  }
  const box = b.rect();

  // Designator and value: right of tall symbols, above wide ones and boxes.
  const texts: PlacedText[] = [];
  const lines: { text: string; role: PlacedText['role'] }[] = [
    { text: component.designator, role: 'designator' },
  ];
  if (component.value) {
    lines.push({ text: component.value, role: 'value' });
  }
  const isBox = symbol.id === 'box' || symbol.id === 'generic' || symbol.id === 'connector';
  if (!isBox && box.h >= box.w) {
    const midY = box.y + box.h / 2;
    const y0 = midY - (lines.length - 1) * 0.6;
    lines.forEach((l, i) => {
      texts.push({
        x: box.x + box.w + 0.6,
        y: y0 + i * 1.2,
        text: l.text,
        anchor: 'start',
        role: l.role,
      });
    });
  } else if (isBox) {
    // Above the body; right-aligned beside a top pin, otherwise left-aligned.
    const hasTop = pins.some((p) => p.dir === 'up');
    const bodyTop = hasTop ? box.y + 2 : box.y;
    const bodyLeft = pins.some((p) => p.dir === 'left') ? box.x + 2 : box.x;
    const bodyRight = pins.some((p) => p.dir === 'right') ? box.x + box.w - 2 : box.x + box.w;
    lines.forEach((l, i) => {
      texts.push({
        x: hasTop ? bodyRight : bodyLeft,
        y: bodyTop - 0.9 - (lines.length - 1 - i) * 1.2,
        text: l.text,
        anchor: hasTop ? 'end' : 'start',
        role: l.role,
      });
    });
  } else {
    lines.forEach((l, i) => {
      texts.push({
        x: box.x + box.w / 2,
        y: box.y - 0.9 - (lines.length - 1 - i) * 1.2,
        text: l.text,
        anchor: 'middle',
        role: l.role,
      });
    });
  }
  const e = new Bounds().addRect(box);
  for (const t of texts) {
    e.addRect(textRect(t.x, t.y, t.text, t.anchor));
  }

  const resolved = resolvePins(component);
  const centre =
    resolved.length === 0
      ? { x: component.position.col, y: component.position.row }
      : {
          x: resolved.reduce((s, p) => s + p.pos.col, 0) / resolved.length,
          y: resolved.reduce((s, p) => s + p.pos.row, 0) / resolved.length,
        };
  return {
    component,
    symbol,
    generic,
    shapes,
    pins,
    texts,
    box,
    extent: e.rect(),
    boardCentre: centre,
  };
}

/** Pushes symbols apart: each goes to the free spot nearest its target. */
function place(items: readonly Prepared[], scale: number, gap: number): Point[] {
  const order = items
    .map((item, i) => ({ item, i }))
    .sort(
      (a, b) =>
        a.item.boardCentre.x - b.item.boardCentre.x ||
        a.item.boardCentre.y - b.item.boardCentre.y ||
        a.i - b.i,
    );
  const placed: SchematicRect[] = [];
  const origins: Point[] = new Array(items.length);
  for (const { item, i } of order) {
    const e = item.extent;
    const tx = Math.round(item.boardCentre.x * scale - (e.x + e.w / 2));
    const ty = Math.round(item.boardCentre.y * scale - (e.y + e.h / 2));
    const fits = (dx: number, dy: number) => {
      const r = inflate(translate(e, tx + dx, ty + dy), gap / 2);
      return !placed.some((p) => overlaps(p, r));
    };
    let best: Point | undefined;
    for (let d = 0; d < 400 && !best; d++) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let dx = -d; dx <= d; dx++) {
        for (const dy of Math.abs(dx) === d ? range(-d, d) : [-d, d]) {
          const dist = dx * dx + dy * dy * 1.2;
          if (dist < bestDist && fits(dx, dy)) {
            bestDist = dist;
            best = { x: tx + dx, y: ty + dy };
          }
        }
      }
    }
    const origin = best ?? { x: tx + 1000 + i * 50, y: ty };
    origins[i] = origin;
    placed.push(inflate(translate(e, origin.x, origin.y), gap / 2));
  }
  return origins;
}

function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = a; i <= b; i++) {
    out.push(i);
  }
  return out;
}

// --- Routing ---------------------------------------------------------------

interface Seg {
  readonly netId: number;
  readonly a: Point;
  readonly b: Point;
}

class Router {
  readonly segs: Seg[] = [];
  /** Points reserved by a net: pin tips, stub ends, wire corners. -1 = no net. */
  readonly owner = new Map<string, number>();
  readonly obstacles: SchematicRect[] = [];

  reserve(p: Point, netId: number): void {
    this.owner.set(key(p), netId);
  }

  addSeg(netId: number, a: Point, b: Point): void {
    if (!samePoint(a, b)) {
      this.segs.push({ netId, a, b });
    }
    this.reserve(a, netId);
    this.reserve(b, netId);
  }

  /** Whether an axis-parallel segment can be added for `netId` without touching anything else. */
  segmentOk(netId: number, a: Point, b: Point): boolean {
    if (a.x !== b.x && a.y !== b.y) {
      return false;
    }
    if (samePoint(a, b)) {
      const o = this.owner.get(key(a));
      return o === undefined || o === netId;
    }
    for (const r of this.obstacles) {
      if (segmentHitsRect(a, b, r)) {
        return false;
      }
    }
    // Reserved points of other nets on the segment (including its ends).
    const steps = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const sx = Math.sign(b.x - a.x);
    const sy = Math.sign(b.y - a.y);
    for (let i = 0; i <= steps; i++) {
      const o = this.owner.get(`${a.x + sx * i},${a.y + sy * i}`);
      if (o !== undefined && o !== netId) {
        return false;
      }
    }
    for (const s of this.segs) {
      if (s.netId === netId) {
        continue;
      }
      if (collinearOverlap(a, b, s.a, s.b)) {
        return false;
      }
      // Our ends on their wire would read as a junction.
      if (onSegment(a, s.a, s.b) || onSegment(b, s.a, s.b)) {
        return false;
      }
    }
    return true;
  }

  pathOk(netId: number, points: readonly Point[]): boolean {
    for (let i = 1; i < points.length; i++) {
      if (!this.segmentOk(netId, points[i - 1] as Point, points[i] as Point)) {
        return false;
      }
    }
    return true;
  }
}

/** Candidate orthogonal paths from s to t: two L shapes, then Z and U shapes via channels. */
function candidatePaths(s: Point, t: Point): Point[][] {
  const paths: Point[][] = [];
  const dedupe = (pts: Point[]) =>
    pts.filter((p, i) => i === 0 || !samePoint(p, pts[i - 1] as Point));
  if (s.x === t.x || s.y === t.y) {
    paths.push([s, t]);
  }
  paths.push(dedupe([s, { x: t.x, y: s.y }, t]), dedupe([s, { x: s.x, y: t.y }, t]));
  const xs = new Set<number>([Math.round((s.x + t.x) / 2)]);
  const ys = new Set<number>([Math.round((s.y + t.y) / 2)]);
  for (let k = 1; k <= 12; k++) {
    for (const v of [s.x - k, s.x + k, t.x - k, t.x + k]) {
      xs.add(v);
    }
    for (const v of [s.y - k, s.y + k, t.y - k, t.y + k]) {
      ys.add(v);
    }
  }
  for (const x of xs) {
    paths.push(dedupe([s, { x, y: s.y }, { x, y: t.y }, t]));
  }
  for (const y of ys) {
    paths.push(dedupe([s, { x: s.x, y }, { x: t.x, y }, t]));
  }
  return paths;
}

/** Paths with two channels (four corners), for pins that face away from each other. */
function detourPaths(s: Point, t: Point): Point[][] {
  const paths: Point[][] = [];
  const offsets = [1, 2, 3, 4, 6, 8, 12, 16];
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const k of offsets) {
    for (const v of [s.x - k, s.x + k, t.x - k, t.x + k]) {
      xs.add(v);
    }
    for (const v of [s.y - k, s.y + k, t.y - k, t.y + k]) {
      ys.add(v);
    }
  }
  for (const x of xs) {
    for (const y of ys) {
      // Leave vertically, cross over, approach horizontally – and the other way round.
      paths.push([s, { x: s.x, y }, { x, y }, { x, y: t.y }, t]);
      paths.push([s, { x, y: s.y }, { x, y }, { x: t.x, y }, t]);
    }
  }
  return paths;
}

function pathCost(points: readonly Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    len += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  return len + 3 * (points.length - 2);
}

const manhattan = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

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
  const findLabel = (
    net: NetlistNet,
    st: Stub,
    kind: NetLabel['kind'],
  ): Placement | undefined => {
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
