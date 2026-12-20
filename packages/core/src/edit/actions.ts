import { resolvePins } from '../derive/pins';
import { isOnBoard, nextAlongStrip, sameBoard, takesSolderBlobs } from '../model/board';
import type { Board, BoardDocument, ComponentInstance, Cut, Side, Wire } from '../model/document';
import {
  defaultParams,
  type FootprintDef,
  type FootprintLibrary,
  type ParamValues,
} from '../model/footprint';
import {
  addPos,
  type GridPos,
  isAdjacent,
  type Rotation,
  rotateClockwise,
  rotateOffset,
  samePos,
} from '../model/grid';

/*
 * Editing actions: pure functions `(doc, …) => doc`.
 * They never mutate their input and return the same object if nothing changes,
 * so callers can skip history entries for no-ops (`next === doc`).
 * Ids are passed in by the caller to keep the functions deterministic.
 */

// --- Selection ------------------------------------------------------------

export interface Selection {
  readonly components: readonly string[];
  readonly wires: readonly string[];
  readonly cuts: readonly string[];
}

export const EMPTY_SELECTION: Selection = { components: [], wires: [], cuts: [] };

export function isSelectionEmpty(s: Selection): boolean {
  return s.components.length === 0 && s.wires.length === 0 && s.cuts.length === 0;
}

/** Drops ids that no longer exist in the document. */
export function pruneSelection(doc: BoardDocument, s: Selection): Selection {
  const has = (list: readonly { id: string }[]) => {
    const ids = new Set(list.map((x) => x.id));
    return (id: string) => ids.has(id);
  };
  return {
    components: s.components.filter(has(doc.components)),
    wires: s.wires.filter(has(doc.wires)),
    cuts: s.cuts.filter(has(doc.cuts)),
  };
}

// --- Designators ----------------------------------------------------------

/** Lowest free designator for a prefix, e.g. `R3` if R1, R2 and R4 exist. */
export function nextDesignator(doc: BoardDocument, prefix: string): string {
  const used = new Set<number>();
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  for (const c of doc.components) {
    const m = pattern.exec(c.designator);
    if (m?.[1]) {
      used.add(Number(m[1]));
    }
  }
  let n = 1;
  while (used.has(n)) {
    n++;
  }
  return `${prefix}${n}`;
}

// --- Components -----------------------------------------------------------

export interface NewComponent {
  readonly id: string;
  readonly position: GridPos;
  readonly rotation?: Rotation;
  readonly params?: ParamValues;
  /** Defaults to the next free designator for the footprint's prefix. */
  readonly designator?: string;
  readonly value?: string;
}

/** Creates a component instance with a fresh pin snapshot from the footprint. */
export function createComponent(
  doc: BoardDocument,
  def: FootprintDef,
  opts: NewComponent,
): ComponentInstance {
  const params = defaultParams(def, opts.params);
  const component: ComponentInstance = {
    id: opts.id,
    footprint: def.id,
    params,
    pins: def.build(params).pins,
    position: opts.position,
    rotation: opts.rotation ?? 0,
    designator: opts.designator ?? nextDesignator(doc, def.designatorPrefix),
  };
  return opts.value === undefined ? component : { ...component, value: opts.value };
}

export function addComponent(doc: BoardDocument, component: ComponentInstance): BoardDocument {
  return { ...doc, components: [...doc.components, component] };
}

function mapComponents(
  doc: BoardDocument,
  ids: readonly string[],
  fn: (c: ComponentInstance) => ComponentInstance,
): BoardDocument {
  if (ids.length === 0) {
    return doc;
  }
  const set = new Set(ids);
  let changed = false;
  const components = doc.components.map((c) => {
    if (!set.has(c.id)) {
      return c;
    }
    const next = fn(c);
    changed ||= next !== c;
    return next;
  });
  return changed ? { ...doc, components } : doc;
}

/** Changes designator and/or value. An empty value removes it. */
export function updateComponentLabels(
  doc: BoardDocument,
  id: string,
  labels: { designator?: string; value?: string },
): BoardDocument {
  return mapComponents(doc, [id], (c) => {
    const designator = labels.designator?.trim() || c.designator;
    const value = labels.value === undefined ? c.value : labels.value.trim();
    if (designator === c.designator && value === c.value) {
      return c;
    }
    const { value: _old, ...rest } = c;
    return value ? { ...rest, designator, value } : { ...rest, designator };
  });
}

/**
 * Sets the part used for the schematic pinout (`PartDef.id`, or `none` for the
 * generic symbol). `undefined` or an empty string returns to recognising the
 * part from the value. Does not touch pins.
 */
export function setComponentPart(
  doc: BoardDocument,
  id: string,
  part: string | undefined,
): BoardDocument {
  const next = part?.trim() || undefined;
  return mapComponents(doc, [id], (c) => {
    if (next === c.part) {
      return c;
    }
    const { part: _old, ...rest } = c;
    return next ? { ...rest, part: next } : rest;
  });
}

/** Marks parts as fixed (or not): the layout optimizer never moves a fixed part. */
export function setComponentsFixed(
  doc: BoardDocument,
  ids: readonly string[],
  fixed: boolean,
): BoardDocument {
  return mapComponents(doc, ids, (c) => {
    if ((c.fixed === true) === fixed) {
      return c;
    }
    const { fixed: _old, ...rest } = c;
    return fixed ? { ...rest, fixed: true } : rest;
  });
}

/** Sets parameters and rebuilds the pin snapshot from the library. */
export function setComponentParams(
  doc: BoardDocument,
  id: string,
  params: ParamValues,
  library: FootprintLibrary,
): BoardDocument {
  return mapComponents(doc, [id], (c) => {
    const def = library.get(c.footprint);
    if (!def) {
      return c;
    }
    const merged = defaultParams(def, { ...c.params, ...params });
    return { ...c, params: merged, pins: def.build(merged).pins };
  });
}

/** "Update component": replaces outdated pin snapshots with the library version. */
export function refreshComponentPins(
  doc: BoardDocument,
  ids: readonly string[],
  library: FootprintLibrary,
): BoardDocument {
  return mapComponents(doc, ids, (c) => {
    const def = library.get(c.footprint);
    return def ? { ...c, pins: def.build(c.params).pins } : c;
  });
}

// --- Wires and cuts -------------------------------------------------------

/** Adds a wire; ignored if both ends are the same hole. */
export function addWire(doc: BoardDocument, wire: Wire): BoardDocument {
  if (samePos(wire.from, wire.to)) {
    return doc;
  }
  // A solder blob already joins these holes: the wire would only hide under it.
  if (doc.wires.some((w) => w.blob && joinsHoles(w, wire.from, wire.to))) {
    return doc;
  }
  return { ...doc, wires: [...doc.wires, wire] };
}

/**
 * Moves one end of a wire to another hole; the other end stays where it is.
 * Ignored for unknown wires, solder blobs (they always join two adjacent holes),
 * a hole off the board, the hole the end is already on, and the hole of the other
 * end (the wire would have no length).
 */
export function moveWireEnd(
  doc: BoardDocument,
  id: string,
  end: 'from' | 'to',
  to: GridPos,
): BoardDocument {
  const wire = doc.wires.find((w) => w.id === id);
  if (!wire || wire.blob || !isOnBoard(doc.board, to)) {
    return doc;
  }
  const other = end === 'from' ? wire.to : wire.from;
  if (samePos(wire[end], to) || samePos(other, to)) {
    return doc;
  }
  return {
    ...doc,
    wires: doc.wires.map((w) => (w === wire ? { ...w, [end]: { ...to } } : w)),
  };
}

/** Whether a wire or solder blob runs between exactly these two holes (both orders). */
function joinsHoles(w: Wire, a: GridPos, b: GridPos): boolean {
  return (samePos(w.from, a) && samePos(w.to, b)) || (samePos(w.from, b) && samePos(w.to, a));
}

/** Whether a copper strip already joins two holes directly, without a knife cut between them. */
export function joinedByStrip(doc: BoardDocument, a: GridPos, b: GridPos): boolean {
  const gapAt = (p: GridPos) => doc.cuts.some((c) => c.kind === 'gap' && samePos(c.at, p));
  const joins = (from: GridPos, to: GridPos) => {
    const next = nextAlongStrip(doc.board, from);
    return next !== undefined && samePos(next, to) && !gapAt(from);
  };
  return joins(a, b) || joins(b, a);
}

/**
 * Adds a solder blob between two adjacent holes, or removes the one already there.
 * Ignored for holes that are not adjacent, off the board, already joined by a
 * copper strip (the blob would do nothing), or on a board that is not soldered
 * (breadboard). A blob is always on the copper side. It replaces wires between
 * the same two holes (one undo step): they would join nothing new and could not
 * be seen next to the blob.
 */
export function toggleBlob(
  doc: BoardDocument,
  blob: { readonly id: string; readonly from: GridPos; readonly to: GridPos },
): BoardDocument {
  const existing = doc.wires.find((w) => w.blob && joinsHoles(w, blob.from, blob.to));
  if (existing) {
    return { ...doc, wires: doc.wires.filter((w) => w !== existing) };
  }
  if (
    !takesSolderBlobs(doc.board) ||
    !isAdjacent(blob.from, blob.to) ||
    !isOnBoard(doc.board, blob.from) ||
    !isOnBoard(doc.board, blob.to) ||
    joinedByStrip(doc, blob.from, blob.to)
  ) {
    return doc;
  }
  const wire: Wire = { id: blob.id, from: blob.from, to: blob.to, side: 'bottom', blob: true };
  const others = doc.wires.filter((w) => !joinsHoles(w, blob.from, blob.to));
  return { ...doc, wires: [...others, wire] };
}

/**
 * Adds a cut, or removes it if the same kind of cut already exists there.
 * Gap cuts at the end of a strip (no next hole) and cuts off the board are ignored.
 */
export function toggleCut(doc: BoardDocument, cut: Cut): BoardDocument {
  const existing = doc.cuts.find((c) => c.kind === cut.kind && samePos(c.at, cut.at));
  if (existing) {
    return { ...doc, cuts: doc.cuts.filter((c) => c !== existing) };
  }
  if (!isOnBoard(doc.board, cut.at)) {
    return doc;
  }
  if (cut.kind === 'gap' && !nextAlongStrip(doc.board, cut.at)) {
    return doc;
  }
  return { ...doc, cuts: [...doc.cuts, cut] };
}

/** Moves wires to the other board side. Solder blobs stay on the copper side. */
export function setWireSide(doc: BoardDocument, ids: readonly string[], side: Side): BoardDocument {
  const set = new Set(ids);
  const moves = (w: Wire) => set.has(w.id) && w.side !== side && !w.blob;
  if (!doc.wires.some(moves)) {
    return doc;
  }
  return { ...doc, wires: doc.wires.map((w) => (moves(w) ? { ...w, side } : w)) };
}

// --- Selection-wide actions ----------------------------------------------

export function removeItems(doc: BoardDocument, s: Selection): BoardDocument {
  if (isSelectionEmpty(s)) {
    return doc;
  }
  const c = new Set(s.components);
  const w = new Set(s.wires);
  const k = new Set(s.cuts);
  return {
    ...doc,
    components: doc.components.filter((x) => !c.has(x.id)),
    wires: doc.wires.filter((x) => !w.has(x.id)),
    cuts: doc.cuts.filter((x) => !k.has(x.id)),
  };
}

export function moveItems(doc: BoardDocument, s: Selection, delta: GridPos): BoardDocument {
  if (isSelectionEmpty(s) || (delta.col === 0 && delta.row === 0)) {
    return doc;
  }
  const c = new Set(s.components);
  const w = new Set(s.wires);
  const k = new Set(s.cuts);
  return {
    ...doc,
    components: doc.components.map((x) =>
      c.has(x.id) ? { ...x, position: addPos(x.position, delta) } : x,
    ),
    wires: doc.wires.map((x) =>
      w.has(x.id) ? { ...x, from: addPos(x.from, delta), to: addPos(x.to, delta) } : x,
    ),
    cuts: doc.cuts.map((x) => (k.has(x.id) ? { ...x, at: addPos(x.at, delta) } : x)),
  };
}

/** All grid points that make up the selected items (pins, wire ends, cuts). */
export function selectionPoints(doc: BoardDocument, s: Selection): GridPos[] {
  const c = new Set(s.components);
  const w = new Set(s.wires);
  const k = new Set(s.cuts);
  return [
    ...doc.components.filter((x) => c.has(x.id)).flatMap((x) => resolvePins(x).map((p) => p.pos)),
    ...doc.wires.filter((x) => w.has(x.id)).flatMap((x) => [x.from, x.to]),
    ...doc.cuts.filter((x) => k.has(x.id)).map((x) => x.at),
  ];
}

/**
 * Rotates the selection 90° clockwise. The bounding box of the selected
 * points stays centred where it was (rounded towards the old position), and
 * four rotations restore the original layout exactly.
 */
export function rotateItems(doc: BoardDocument, s: Selection): BoardDocument {
  const points = selectionPoints(doc, s);
  if (points.length === 0) {
    return doc;
  }
  const bbox = (ps: readonly GridPos[]) => ({
    col: Math.min(...ps.map((p) => p.col)),
    row: Math.min(...ps.map((p) => p.row)),
    w: Math.max(...ps.map((p) => p.col)) - Math.min(...ps.map((p) => p.col)),
    h: Math.max(...ps.map((p) => p.row)) - Math.min(...ps.map((p) => p.row)),
  });
  const before = bbox(points);
  const rotated = bbox(points.map((p) => rotateOffset(p, 90)));
  // Keep the centre: shift the top-left corner by half the size difference.
  // Truncating towards zero makes two rotations cancel out exactly.
  const d = before.w - before.h;
  const target = {
    col: before.col + Math.trunc(d / 2) + 0,
    row: before.row + Math.trunc(-d / 2) + 0,
  };
  const shift = { col: target.col - rotated.col, row: target.row - rotated.row };
  const turn = (p: GridPos) => addPos(rotateOffset(p, 90), shift);

  const c = new Set(s.components);
  const w = new Set(s.wires);
  const k = new Set(s.cuts);
  return {
    ...doc,
    components: doc.components.map((x) =>
      c.has(x.id) ? { ...x, position: turn(x.position), rotation: rotateClockwise(x.rotation) } : x,
    ),
    wires: doc.wires.map((x) => (w.has(x.id) ? { ...x, from: turn(x.from), to: turn(x.to) } : x)),
    cuts: doc.cuts.map((x) => (k.has(x.id) ? { ...x, at: turn(x.at) } : x)),
  };
}

// --- Board ----------------------------------------------------------------

/**
 * Changes board size, type or strip direction. Items are kept even if they end up
 * off the board (they show up as conflicts), so nothing is lost silently.
 */
export function setBoard(doc: BoardDocument, board: Board): BoardDocument {
  if (sameBoard(doc.board, board)) {
    return doc;
  }
  return { ...doc, board };
}
