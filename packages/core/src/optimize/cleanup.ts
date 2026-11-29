import { redundantCuts, redundantWires } from '../check/layout';
import { derive } from '../derive/derive';
import { isOnBoard } from '../model/board';
import type { BoardDocument, Cut } from '../model/document';
import type { GridPos } from '../model/grid';
import { usedPositions } from './bounds';
import { connectivityKey, pinGroups } from './connectivity';
import { type LayoutMetrics, layoutMetrics } from './metrics';
import { routeForPlacement } from './route';

/*
 * Stage 1 of the layout optimization: make a layout smaller and simpler
 * without moving any component. Every step is only accepted if the pins stay
 * connected exactly as before, so the circuit cannot change.
 */

export interface CleanupOptions {
  /** Remove cuts that separate nothing, and duplicate cuts. Default `true`. */
  readonly cuts?: boolean;
  /** Remove wires that connect what is already connected. Default `true`. */
  readonly wires?: boolean;
  /** Shrink the board to the area that is actually used. Default `true`. */
  readonly trim?: boolean;
  /**
   * Replace all cuts and wires by a freshly derived minimal set (see
   * `routeForPlacement`) if that is better. Needs `newId`. Default `false`,
   * because it discards the user's own choice of wire positions.
   */
  readonly reroute?: boolean;
  /** Creates ids for the cuts and wires of `reroute`. */
  readonly newId?: () => string;
}

export interface CleanupResult {
  /** The input object itself if nothing changed. */
  readonly doc: BoardDocument;
  /** All cuts removed, including `duplicateCuts`. */
  readonly removedCuts: number;
  /** Cuts removed because an equal cut was already at the same place. */
  readonly duplicateCuts: number;
  readonly removedWires: number;
  /** Whether the board got smaller. */
  readonly trimmed: boolean;
  /** Whether cuts and wires were replaced by freshly derived ones. */
  readonly rerouted: boolean;
  readonly before: LayoutMetrics;
  readonly after: LayoutMetrics;
}

/** Upper bound for the passes below; cuts and wires can only enable each other a few times. */
const MAX_PASSES = 8;

/**
 * Removes items as long as the circuit stays the same. The checks of
 * `check/layout` name the likely candidates; they are tried all at once first
 * (cheap), then one at a time, because two cuts can each be redundant on
 * their own but not together. Every other item is tried after them: those
 * checks look at strips only and miss, for example, a wire between two
 * strips that carry no pins.
 */
function removeWhileSameCircuit(
  doc: BoardDocument,
  key: string,
  likely: readonly string[],
  all: readonly string[],
  without: (doc: BoardDocument, ids: ReadonlySet<string>) => BoardDocument,
): { doc: BoardDocument; removed: number } {
  const keeps = (d: BoardDocument) => connectivityKey(derive(d)) === key;
  const likelySet = new Set(likely);
  let todo = [...likely, ...all.filter((id) => !likelySet.has(id))];
  let current = doc;
  let removed = 0;
  if (likely.length > 1) {
    const bulk = without(current, likelySet);
    if (keeps(bulk)) {
      current = bulk;
      removed = likely.length;
      todo = todo.slice(likely.length);
    }
  }
  for (const id of todo) {
    const next = without(current, new Set([id]));
    if (keeps(next)) {
      current = next;
      removed++;
    }
  }
  return { doc: current, removed };
}

/** Fewer cuts and wires win; with the same count, shorter wires. */
function isBetter(a: LayoutMetrics, b: LayoutMetrics): boolean {
  const parts = (m: LayoutMetrics) => m.cuts + m.wires;
  return parts(a) < parts(b) || (parts(a) === parts(b) && a.wireLength < b.wireLength - 1e-9);
}

/** Drops cuts that repeat an earlier one (same kind and position). */
function dedupeCuts(doc: BoardDocument): BoardDocument {
  const seen = new Set<string>();
  const cuts: Cut[] = [];
  for (const cut of doc.cuts) {
    const key = `${cut.kind}:${cut.at.col},${cut.at.row}`;
    if (!seen.has(key)) {
      seen.add(key);
      cuts.push(cut);
    }
  }
  return cuts.length === doc.cuts.length ? doc : { ...doc, cuts };
}

export interface TrimOptions {
  /**
   * Only remove rows and columns at the far edges (right and bottom), so no
   * item changes its position. For layouts with fixed parts.
   */
  readonly keepOrigin?: boolean;
}

/**
 * Cuts the board down to the bounding box of everything on it and moves all
 * items accordingly. Unused rows and columns at the edges carry no
 * connection, so the circuit stays the same. Returns the input if the board
 * is empty, already tight, or an item lies off the board.
 */
export function trimBoard(doc: BoardDocument, options: TrimOptions = {}): BoardDocument {
  const used = usedPositions(doc);
  if (used.length === 0 || used.some((p) => !isOnBoard(doc.board, p))) {
    return doc;
  }
  const minCol = options.keepOrigin ? 0 : Math.min(...used.map((p) => p.col));
  const maxCol = Math.max(...used.map((p) => p.col));
  const minRow = options.keepOrigin ? 0 : Math.min(...used.map((p) => p.row));
  const maxRow = Math.max(...used.map((p) => p.row));
  const cols = maxCol - minCol + 1;
  const rows = maxRow - minRow + 1;
  if (cols === doc.board.cols && rows === doc.board.rows) {
    return doc;
  }
  const shift = (p: GridPos): GridPos => ({ col: p.col - minCol, row: p.row - minRow });
  return {
    ...doc,
    board: { ...doc.board, cols, rows },
    components: doc.components.map((c) => ({ ...c, position: shift(c.position) })),
    wires: doc.wires.map((w) => ({ ...w, from: shift(w.from), to: shift(w.to) })),
    cuts: doc.cuts.map((c) => ({ ...c, at: shift(c.at) })),
  };
}

/**
 * Simplifies a layout without moving components: removes redundant cuts and
 * wires, then optionally shrinks the board to the used area.
 *
 * The circuit is never changed: a step that would connect or disconnect any
 * pins is skipped.
 */
export function cleanupLayout(doc: BoardDocument, options: CleanupOptions = {}): CleanupResult {
  const { cuts = true, wires = true, trim = true, reroute = false, newId } = options;
  const before = layoutMetrics(doc);
  const original = derive(doc);
  const key = connectivityKey(original);
  const conflictsBefore = original.conflicts.length;

  let current = doc;
  let removedCuts = 0;
  let duplicateCuts = 0;
  let removedWires = 0;

  if (cuts) {
    const deduped = dedupeCuts(current);
    duplicateCuts = current.cuts.length - deduped.cuts.length;
    removedCuts += duplicateCuts;
    current = deduped;
  }
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    if (cuts) {
      const result = removeWhileSameCircuit(
        current,
        key,
        redundantCuts(current, derive(current)).flatMap((h) => (h.cutId ? [h.cutId] : [])),
        current.cuts.map((c) => c.id),
        (d, ids) => ({ ...d, cuts: d.cuts.filter((c) => !ids.has(c.id)) }),
      );
      current = result.doc;
      removedCuts += result.removed;
      changed ||= result.removed > 0;
    }
    if (wires) {
      const result = removeWhileSameCircuit(
        current,
        key,
        redundantWires(current, derive(current)).flatMap((h) => (h.wireId ? [h.wireId] : [])),
        current.wires.map((w) => w.id),
        (d, ids) => ({ ...d, wires: d.wires.filter((w) => !ids.has(w.id)) }),
      );
      current = result.doc;
      removedWires += result.removed;
      changed ||= result.removed > 0;
    }
    if (!changed) {
      break;
    }
  }

  let rerouted = false;
  if (reroute && newId) {
    const routed = routeForPlacement(current, pinGroups(derive(current)), newId);
    if (
      routed.ok &&
      isBetter(layoutMetrics(routed.doc), layoutMetrics(current)) &&
      derive(routed.doc).conflicts.length <= derive(current).conflicts.length
    ) {
      current = routed.doc;
      rerouted = true;
    }
  }

  let trimmed = false;
  if (trim) {
    const smaller = trimBoard(current, { keepOrigin: current.components.some((c) => c.fixed) });
    const model = derive(smaller);
    // Belt and braces: trimming is expected to be safe, but never risk the circuit.
    if (
      smaller !== current &&
      connectivityKey(model) === key &&
      model.conflicts.length <= conflictsBefore
    ) {
      current = smaller;
      trimmed = true;
    }
  }

  if (current === doc) {
    return {
      doc,
      removedCuts: 0,
      duplicateCuts: 0,
      removedWires: 0,
      trimmed: false,
      rerouted: false,
      before,
      after: before,
    };
  }
  return {
    doc: current,
    removedCuts,
    duplicateCuts,
    removedWires,
    trimmed,
    rerouted,
    before,
    after: layoutMetrics(current),
  };
}
