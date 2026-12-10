import { resolvePins } from '../derive/pins';
import { MAX_BOARD_SIZE } from '../file/format';
import { nextAlongStrip, prevAlongStrip } from '../model/board';
import type { BoardDocument, ComponentInstance, Cut, Wire } from '../model/document';
import {
  defaultParams,
  type FootprintLibrary,
  numParam,
  type ParamDef,
  samePins,
} from '../model/footprint';
import { type GridPos, isAdjacent, rotateOffset, samePos } from '../model/grid';
import { EMPTY_SELECTION, type Selection } from './actions';

/*
 * Inserting and removing whole columns or rows of the board.
 *
 * Everything behind the line moves along by one hole. Parts whose pins lie on
 * both sides of the line keep their pins in the same holes relative to the
 * rest of the layout: a two-lead part with an adjustable pitch (resistor,
 * diode, capacitor …) is stretched or shrunk; any other part blocks the edit,
 * because its pin spacing is fixed. Removing a line drops the parts and wires
 * that have a pin or an end on it; the caller asks the user first
 * (`LineEditOk.removed`).
 */

/** A column (`col`) or a row (`row`) of holes. */
export type LineAxis = 'col' | 'row';

export interface LineEditOk {
  readonly ok: true;
  readonly doc: BoardDocument;
  /** Parts and wires that were dropped because they had a pin or an end on the removed line. */
  readonly removed: Selection;
  /** Ids of parts whose pitch was changed to keep their pins in place. */
  readonly stretched: readonly string[];
}

export interface LineEditBlocked {
  readonly ok: false;
  /**
   * `fixed-spacing`: parts with a fixed pin spacing span the line (see `components`).
   * `board-size`: the board would get smaller than 1 or larger than `MAX_BOARD_SIZE`.
   */
  readonly reason: 'fixed-spacing' | 'board-size';
  readonly components: readonly string[];
}

export type LineEditResult = LineEditOk | LineEditBlocked;

const along = (axis: LineAxis, p: GridPos) => (axis === 'col' ? p.col : p.row);
const withAxis = (axis: LineAxis, p: GridPos, v: number): GridPos =>
  axis === 'col' ? { col: v, row: p.row } : { col: p.col, row: v };
const mapPos = (axis: LineAxis, p: GridPos, f: (v: number) => number): GridPos => {
  const v = along(axis, p);
  const next = f(v);
  return next === v ? p : withAxis(axis, p, next);
};

/**
 * Rebuilds a two-lead part with pitch `pitch` so that its pins end up in
 * `targets` (by pin id). Returns `null` if the part cannot be stretched that
 * way: no integer `pitch` parameter, an outdated pin snapshot, a pitch out of
 * range, or pins that would not land on the targets.
 */
function stretched(
  component: ComponentInstance,
  library: FootprintLibrary,
  delta: 1 | -1,
  targets: ReadonlyMap<string, GridPos>,
): ComponentInstance | null {
  const def = library.get(component.footprint);
  const pitchDef: ParamDef | undefined = def?.params.find(
    (p) => p.key === 'pitch' && p.type === 'int',
  );
  if (!def || !pitchDef || component.pins.length !== 2) {
    return null;
  }
  if (!samePins(component.pins, def.build(component.params).pins)) {
    return null;
  }
  const pitch = numParam(pitchDef, component.params) + delta;
  const params = defaultParams(def, { ...component.params, pitch });
  if (params.pitch !== pitch) {
    return null;
  }
  const pins = def.build(params).pins;
  const first = pins[0];
  const firstTarget = first && targets.get(first.id);
  if (!first || !firstTarget) {
    return null;
  }
  const offset = rotateOffset(first.offset, component.rotation);
  const anchor = { col: firstTarget.col - offset.col, row: firstTarget.row - offset.row };
  const next: ComponentInstance = { ...component, params, pins, position: anchor };
  const fits = resolvePins(next).every((p) => {
    const target = targets.get(p.pinId);
    return target !== undefined && samePos(target, p.pos);
  });
  return fits ? next : null;
}

/** Board size along the axis. */
const sizeOf = (doc: BoardDocument, axis: LineAxis) =>
  axis === 'col' ? doc.board.cols : doc.board.rows;
const resized = (doc: BoardDocument, axis: LineAxis, delta: number) =>
  axis === 'col'
    ? { ...doc.board, cols: doc.board.cols + delta }
    : { ...doc.board, rows: doc.board.rows + delta };

/**
 * Moves every component through `f` (a strictly increasing map of the
 * coordinate along `axis`). Parts that only move are shifted; parts whose pin
 * spacing changes are stretched or reported as blocking.
 */
function mapComponents(
  doc: BoardDocument,
  axis: LineAxis,
  f: (v: number) => number,
  delta: 1 | -1,
  library: FootprintLibrary,
): { components: ComponentInstance[]; stretched: string[]; blockers: string[] } {
  const stretchedIds: string[] = [];
  const blockers: string[] = [];
  const components = doc.components.map((c) => {
    const pins = resolvePins(c);
    const shifts = new Set(pins.map((p) => f(along(axis, p.pos)) - along(axis, p.pos)));
    if (pins.length === 0) {
      shifts.add(f(along(axis, c.position)) - along(axis, c.position));
    }
    if (shifts.size === 1) {
      const [shift = 0] = shifts;
      return shift === 0
        ? c
        : { ...c, position: withAxis(axis, c.position, along(axis, c.position) + shift) };
    }
    const targets = new Map(pins.map((p) => [p.pinId, mapPos(axis, p.pos, f)]));
    const next = stretched(c, library, delta, targets);
    if (next) {
      stretchedIds.push(c.id);
      return next;
    }
    blockers.push(c.id);
    return c;
  });
  return { components, stretched: stretchedIds, blockers };
}

const mapWire = (axis: LineAxis, w: Wire, f: (v: number) => number): Wire => {
  const from = mapPos(axis, w.from, f);
  const to = mapPos(axis, w.to, f);
  if (from === w.from && to === w.to) {
    return w;
  }
  // A solder blob stretched across a new line becomes a bare wire, so the circuit stays.
  if (w.blob && !isAdjacent(from, to)) {
    const { blob: _, ...wire } = w;
    return { ...wire, from, to };
  }
  return { ...w, from, to };
};

/**
 * Inserts an empty column or row so that it gets index `index`
 * (0 = before the first line, size = after the last one).
 */
export function insertLine(
  doc: BoardDocument,
  axis: LineAxis,
  index: number,
  library: FootprintLibrary,
): LineEditResult {
  if (sizeOf(doc, axis) >= MAX_BOARD_SIZE) {
    return { ok: false, reason: 'board-size', components: [] };
  }
  const f = (v: number) => (v >= index ? v + 1 : v);
  const moved = mapComponents(doc, axis, f, 1, library);
  if (moved.blockers.length > 0) {
    return { ok: false, reason: 'fixed-spacing', components: moved.blockers };
  }
  return {
    ok: true,
    doc: {
      ...doc,
      board: resized(doc, axis, 1),
      components: moved.components,
      wires: doc.wires.map((w) => mapWire(axis, w, f)),
      // A gap right before the new line stays where it is: the new holes join
      // the strip behind it, which carries no pins yet.
      cuts: doc.cuts.map((k) => {
        const at = mapPos(axis, k.at, f);
        return at === k.at ? k : { ...k, at };
      }),
    },
    removed: EMPTY_SELECTION,
    stretched: moved.stretched,
  };
}

/**
 * What removing a line would drop, without changing anything: parts with a
 * pin and wires with an end on it. Cuts on the line are not listed; they go
 * (or move, see `removeLine`) without asking.
 */
export function itemsOnLine(doc: BoardDocument, axis: LineAxis, index: number): Selection {
  const on = (p: GridPos) => along(axis, p) === index;
  return {
    components: doc.components
      .filter((c) => resolvePins(c).some((p) => on(p.pos)))
      .map((c) => c.id),
    wires: doc.wires.filter((w) => on(w.from) || on(w.to)).map((w) => w.id),
    cuts: [],
  };
}

/**
 * Removes the column or row `index`. Parts with a pin and wires with an end
 * on it are dropped (listed in `removed`). Cuts on it are dropped, except
 * where they separate the strip running across the line: such a cut becomes a
 * gap between the two holes that meet, so the circuit of the remaining parts
 * stays the same.
 */
export function removeLine(
  doc: BoardDocument,
  axis: LineAxis,
  index: number,
  library: FootprintLibrary,
): LineEditResult {
  if (sizeOf(doc, axis) <= 1) {
    return { ok: false, reason: 'board-size', components: [] };
  }
  const removed = itemsOnLine(doc, axis, index);
  const gone = new Set(removed.components);
  const kept: BoardDocument = { ...doc, components: doc.components.filter((c) => !gone.has(c.id)) };

  const f = (v: number) => (v > index ? v - 1 : v);
  const moved = mapComponents(kept, axis, f, -1, library);
  if (moved.blockers.length > 0) {
    return { ok: false, reason: 'fixed-spacing', components: moved.blockers };
  }

  const goneWires = new Set(removed.wires);
  const wires = doc.wires.filter((w) => !goneWires.has(w.id)).map((w) => mapWire(axis, w, f));

  return {
    ok: true,
    doc: {
      ...doc,
      board: resized(doc, axis, -1),
      components: moved.components,
      wires,
      cuts: cutsAfterRemoval(doc, axis, index),
    },
    removed,
    stretched: moved.stretched,
  };
}

function cutsAfterRemoval(doc: BoardDocument, axis: LineAxis, index: number): Cut[] {
  const f = (v: number) => (v > index ? v - 1 : v);
  // Whether the strip through a hole runs across the removed line (along the axis).
  const across = (p: GridPos) => {
    const n = nextAlongStrip(doc.board, p) ?? prevAlongStrip(doc.board, p);
    return n !== undefined && along(axis, n) !== along(axis, p);
  };
  const isLast = index === sizeOf(doc, axis) - 1;
  const key = (p: GridPos) => `${p.col},${p.row}`;
  const before = (p: GridPos) => withAxis(axis, p, index - 1);

  // Gaps that stay where they are; a cut on the line never duplicates one.
  const gaps = new Set(
    doc.cuts.filter((k) => k.kind === 'gap' && along(axis, k.at) !== index).map((k) => key(k.at)),
  );
  const result: Cut[] = [];
  for (const cut of doc.cuts) {
    const v = along(axis, cut.at);
    if (v !== index) {
      // A gap in front of the removed last line would end up at the strip end.
      if (cut.kind === 'gap' && across(cut.at) && isLast && v === index - 1) {
        continue;
      }
      const at = mapPos(axis, cut.at, f);
      result.push(at === cut.at ? cut : { ...cut, at });
      continue;
    }
    // On the removed line: if the strip runs across it and holes remain on
    // both sides, keep the separation as a gap in front of the line.
    if (across(cut.at) && index > 0 && !isLast && !gaps.has(key(before(cut.at)))) {
      gaps.add(key(before(cut.at)));
      result.push({ id: cut.id, kind: 'gap', at: before(cut.at) });
    }
  }
  return result;
}
