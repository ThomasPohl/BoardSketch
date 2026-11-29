import { isOnBoard, nextAlongStrip } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import type { Board, BoardDocument, ComponentInstance, Cut, Wire } from '../model/document';
import type { GridPos } from '../model/grid';
import type { Selection } from './actions';

/** A point in grid units that need not lie on a hole (pointer position). */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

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
  const next = nextAlongStrip(board, cut.at);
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
  const component = [...doc.components]
    .reverse()
    .find((c) => inRect(componentBounds(c), p.x, p.y));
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

/**
 * Cut the cut tool would create at a point: a knife gap when the pointer is
 * between two holes along the strip, otherwise a drilled hole. `null` off the board.
 */
export function cutTarget(board: Board, p: Point): Pick<Cut, 'kind' | 'at'> | null {
  const horizontal = board.stripDirection === 'horizontal';
  const along = horizontal ? p.x : p.y;
  const across = Math.round(horizontal ? p.y : p.x) + 0;
  const frac = along - Math.floor(along);
  if (frac >= 0.3 && frac <= 0.7) {
    const base = Math.floor(along) + 0;
    const at = horizontal ? { col: base, row: across } : { col: across, row: base };
    if (isOnBoard(board, at) && isOnBoard(board, nextAlongStrip(board, at))) {
      return { kind: 'gap', at };
    }
    return null;
  }
  const at = snap(p);
  return isOnBoard(board, at) ? { kind: 'hole', at } : null;
}
