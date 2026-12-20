import { resolvePins } from '../derive/pins';
import {
  gapPartner,
  isOnBoard,
  nextAlongStrip,
  prevAlongStrip,
  takesSolderBlobs,
} from '../model/board';
import type { Board, BoardDocument, ComponentInstance, Cut, Wire } from '../model/document';
import type { Point, Rect } from '../model/geometry';
import { type GridPos, samePos } from '../model/grid';
import type { Selection } from './actions';

export type HitItem =
  | { readonly kind: 'component'; readonly id: string }
  | { readonly kind: 'wire'; readonly id: string }
  | { readonly kind: 'cut'; readonly id: string };

/** Nearest hole to a point. */
export function snap(p: Point): GridPos {
  return { col: Math.round(p.x) + 0, row: Math.round(p.y) + 0 };
}

/** Area covered by a component: the box around its pins plus half a hole. */
export function componentBounds(component: ComponentInstance, padding = 0.45): Rect {
  const pins = resolvePins(component).map((p) => p.pos);
  const cols = pins.map((p) => p.col);
  const rows = pins.map((p) => p.row);
  return {
    minX: Math.min(...cols) - padding,
    minY: Math.min(...rows) - padding,
    maxX: Math.max(...cols) + padding,
    maxY: Math.max(...rows) + padding,
  };
}

const inRect = (r: Rect, x: number, y: number) =>
  x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;

function distanceToSegment(p: Point, a: GridPos, b: GridPos): number {
  const dx = b.col - a.col;
  const dy = b.row - a.row;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((p.x - a.col) * dx + (p.y - a.row) * dy) / len2;
  const k = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.col + k * dx), p.y - (a.row + k * dy));
}

/** Centre of a cut as drawn: the hole, or the middle between the two holes of a gap. */
export function cutCenter(board: Board, cut: Cut): Point {
  if (cut.kind === 'hole') {
    return { x: cut.at.col, y: cut.at.row };
  }
  const next = gapPartner(board, cut.at);
  return { x: (cut.at.col + next.col) / 2, y: (cut.at.row + next.row) / 2 };
}

/**
 * Topmost item under a point, in drawing order from the top:
 * top-side wires, components (last drawn first), bottom-side wires, cuts.
 */
export function hitTest(doc: BoardDocument, p: Point): HitItem | null {
  const wireHit = (side: Wire['side']) =>
    [...doc.wires]
      .reverse()
      .find((w) => w.side === side && distanceToSegment(p, w.from, w.to) <= 0.22);

  const top = wireHit('top');
  if (top) {
    return { kind: 'wire', id: top.id };
  }
  const component = [...doc.components].reverse().find((c) => inRect(componentBounds(c), p.x, p.y));
  if (component) {
    return { kind: 'component', id: component.id };
  }
  const bottom = wireHit('bottom');
  if (bottom) {
    return { kind: 'wire', id: bottom.id };
  }
  const cut = [...doc.cuts].reverse().find((c) => {
    const center = cutCenter(doc.board, c);
    return Math.hypot(p.x - center.x, p.y - center.y) <= (c.kind === 'hole' ? 0.4 : 0.3);
  });
  return cut ? { kind: 'cut', id: cut.id } : null;
}

/** How close (grid units) to the hole of a wire end a press grabs that end. */
const WIRE_END_RADIUS = 0.3;

/**
 * The end of a wire under a point (`from` or `to`), or `null` if the point is not near
 * either end. On short wires the nearer end wins. Solder blobs have no grabbable ends.
 */
export function wireEndAt(doc: BoardDocument, wireId: string, p: Point): 'from' | 'to' | null {
  const wire = doc.wires.find((w) => w.id === wireId);
  if (!wire || wire.blob) {
    return null;
  }
  const dFrom = Math.hypot(p.x - wire.from.col, p.y - wire.from.row);
  const dTo = Math.hypot(p.x - wire.to.col, p.y - wire.to.row);
  if (Math.min(dFrom, dTo) > WIRE_END_RADIUS) {
    return null;
  }
  return dFrom <= dTo ? 'from' : 'to';
}

/**
 * Box around the selected items in grid units (half a hole of padding), e.g. to
 * show where a layout hint is. `null` if nothing selected exists.
 */
export function selectionBounds(doc: BoardDocument, selection: Selection): Rect | null {
  const pad = 0.45;
  const boxes: Rect[] = [];
  const around = (points: readonly GridPos[]) => {
    const cols = points.map((p) => p.col);
    const rows = points.map((p) => p.row);
    boxes.push({
      minX: Math.min(...cols) - pad,
      minY: Math.min(...rows) - pad,
      maxX: Math.max(...cols) + pad,
      maxY: Math.max(...rows) + pad,
    });
  };
  const components = new Set(selection.components);
  const wires = new Set(selection.wires);
  const cuts = new Set(selection.cuts);
  for (const c of doc.components) {
    if (components.has(c.id)) {
      boxes.push(componentBounds(c, pad));
    }
  }
  for (const w of doc.wires) {
    if (wires.has(w.id)) {
      around([w.from, w.to]);
    }
  }
  for (const cut of doc.cuts) {
    if (cuts.has(cut.id)) {
      around(cut.kind === 'gap' ? [cut.at, gapPartner(doc.board, cut.at)] : [cut.at]);
    }
  }
  if (boxes.length === 0) {
    return null;
  }
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/** Items lying completely inside a rectangle (rubber-band selection). */
export function itemsInRect(doc: BoardDocument, r: Rect): Selection {
  return {
    components: doc.components
      .filter((c) => resolvePins(c).every((p) => inRect(r, p.pos.col, p.pos.row)))
      .map((c) => c.id),
    wires: doc.wires
      .filter((w) => inRect(r, w.from.col, w.from.row) && inRect(r, w.to.col, w.to.row))
      .map((w) => w.id),
    cuts: doc.cuts
      .filter((c) => {
        const center = cutCenter(doc.board, c);
        return inRect(r, center.x, center.y);
      })
      .map((c) => c.id),
  };
}

export function selectAll(doc: BoardDocument): Selection {
  return {
    components: doc.components.map((c) => c.id),
    wires: doc.wires.map((w) => w.id),
    cuts: doc.cuts.map((c) => c.id),
  };
}

export function selectionOf(item: HitItem): Selection {
  return {
    components: item.kind === 'component' ? [item.id] : [],
    wires: item.kind === 'wire' ? [item.id] : [],
    cuts: item.kind === 'cut' ? [item.id] : [],
  };
}

export function isSelected(s: Selection, item: HitItem): boolean {
  const list = item.kind === 'component' ? s.components : item.kind === 'wire' ? s.wires : s.cuts;
  return list.includes(item.id);
}

/** Adds the item to the selection, or removes it if it is already selected. */
export function toggleInSelection(s: Selection, item: HitItem): Selection {
  const toggle = (list: readonly string[]) =>
    list.includes(item.id) ? list.filter((id) => id !== item.id) : [...list, item.id];
  return {
    components: item.kind === 'component' ? toggle(s.components) : s.components,
    wires: item.kind === 'wire' ? toggle(s.wires) : s.wires,
    cuts: item.kind === 'cut' ? toggle(s.cuts) : s.cuts,
  };
}

export function mergeSelections(a: Selection, b: Selection): Selection {
  const merge = (x: readonly string[], y: readonly string[]) => [...new Set([...x, ...y])];
  return {
    components: merge(a.components, b.components),
    wires: merge(a.wires, b.wires),
    cuts: merge(a.cuts, b.cuts),
  };
}

/** Whether the strip through `pos` runs along `axis` (`col`: horizontally). */
function runsAlong(board: Board, pos: GridPos, axis: 'col' | 'row'): boolean {
  const n = nextAlongStrip(board, pos) ?? prevAlongStrip(board, pos);
  return n !== undefined && (axis === 'col' ? n.row === pos.row : n.col === pos.col);
}

/**
 * Cut the cut tool would create at a point: a knife gap when the pointer is
 * between two holes joined by a strip, otherwise a drilled hole. `null` off
 * the board and between two holes along a strip that no gap can separate
 * (e.g. past the end of the strip).
 */
export function cutTarget(board: Board, p: Point): Pick<Cut, 'kind' | 'at'> | null {
  const between = (v: number) => v - Math.floor(v) >= 0.3 && v - Math.floor(v) <= 0.7;
  const pairs: { at: GridPos; after: GridPos; axis: 'col' | 'row' }[] = [];
  if (between(p.x)) {
    const at = { col: Math.floor(p.x) + 0, row: Math.round(p.y) + 0 };
    pairs.push({ at, after: { col: at.col + 1, row: at.row }, axis: 'col' });
  }
  if (between(p.y)) {
    const at = { col: Math.round(p.x) + 0, row: Math.floor(p.y) + 0 };
    pairs.push({ at, after: { col: at.col, row: at.row + 1 }, axis: 'row' });
  }
  for (const { at, after } of pairs) {
    const next = nextAlongStrip(board, at);
    if (next && samePos(next, after)) {
      return { kind: 'gap', at };
    }
  }
  // Between two holes along a strip direction, but not on one strip: nothing to cut.
  if (
    pairs.some(({ at, after, axis }) => runsAlong(board, at, axis) || runsAlong(board, after, axis))
  ) {
    return null;
  }
  const at = snap(p);
  return isOnBoard(board, at) ? { kind: 'hole', at } : null;
}

/**
 * The two holes a solder blob at a point would join: the pointer must be between
 * two horizontally or vertically adjacent holes (30–70 % of the way) and level
 * with them. `null` off the board, near a hole, diagonally between four holes,
 * and on boards that are not soldered.
 */
export function blobTarget(
  board: Board,
  p: Point,
): { readonly from: GridPos; readonly to: GridPos } | null {
  if (!takesSolderBlobs(board)) {
    return null;
  }
  const between = (v: number) => v - Math.floor(v) >= 0.3 && v - Math.floor(v) <= 0.7;
  const betweenX = between(p.x);
  if (betweenX === between(p.y)) {
    return null;
  }
  const from = betweenX
    ? { col: Math.floor(p.x) + 0, row: Math.round(p.y) + 0 }
    : { col: Math.round(p.x) + 0, row: Math.floor(p.y) + 0 };
  const to = betweenX ? { col: from.col + 1, row: from.row } : { col: from.col, row: from.row + 1 };
  return isOnBoard(board, from) && isOnBoard(board, to) ? { from, to } : null;
}
