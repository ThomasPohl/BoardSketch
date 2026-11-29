import { isOnBoard, nextAlongStrip } from '../derive/derive';
import type { Board, BoardDocument, ComponentInstance, Cut } from '../model/document';
import { addPos, type GridPos, holeKey, rotateOffset } from '../model/grid';

/*
 * DIP ICs on stripboard: the strips running across an IC must be cut between
 * its two pin rows, otherwise opposite pins (1 and 8 of a DIP-8 …) are shorted.
 */

/** Footprints with two parallel pin rows that need their strips cut. */
export const DUAL_ROW_FOOTPRINTS: ReadonlySet<string> = new Set(['dip']);

/** Two pins facing each other across the body, as absolute board positions. */
export interface OppositePins {
  readonly a: { readonly pinId: string; readonly pos: GridPos };
  readonly b: { readonly pinId: string; readonly pos: GridPos };
}

/**
 * Pairs of opposite pins of a two-row component (same unrotated row, one in
 * each column), or an empty list for any other component.
 */
export function oppositePins(component: ComponentInstance): OppositePins[] {
  if (!DUAL_ROW_FOOTPRINTS.has(component.footprint)) {
    return [];
  }
  const cols = [...new Set(component.pins.map((p) => p.offset.col))].sort((x, y) => x - y);
  if (cols.length !== 2) {
    return [];
  }
  const abs = (offset: GridPos) =>
    addPos(component.position, rotateOffset(offset, component.rotation));
  const right = new Map(
    component.pins.filter((p) => p.offset.col === cols[1]).map((p) => [p.offset.row, p]),
  );
  const pairs: OppositePins[] = [];
  for (const p of component.pins) {
    const q = p.offset.col === cols[0] ? right.get(p.offset.row) : undefined;
    if (q) {
      pairs.push({
        a: { pinId: p.id, pos: abs(p.offset) },
        b: { pinId: q.id, pos: abs(q.offset) },
      });
    }
  }
  return pairs;
}

/** Holes from `a` to `b` along one strip, or null if they are not on a common strip line. */
function stripPath(board: Board, a: GridPos, b: GridPos): GridPos[] | null {
  const horizontal = board.stripDirection === 'horizontal';
  if (horizontal ? a.row !== b.row : a.col !== b.col) {
    return null;
  }
  const [first, last] = (horizontal ? a.col <= b.col : a.row <= b.row) ? [a, b] : [b, a];
  const path: GridPos[] = [first];
  let p = first;
  while (holeKey(p) !== holeKey(last)) {
    p = nextAlongStrip(board, p);
    path.push(p);
  }
  return path;
}

/**
 * Whether the copper strip directly connects the two holes, i.e. they lie on
 * the same strip with no cut in between. Wires are not considered.
 */
export function connectedByStrip(doc: BoardDocument, a: GridPos, b: GridPos): boolean {
  const path = stripPath(doc.board, a, b);
  if (!path || !path.every((p) => isOnBoard(doc.board, p))) {
    return false;
  }
  const drilled = new Set(doc.cuts.filter((c) => c.kind === 'hole').map((c) => holeKey(c.at)));
  const gaps = new Set(doc.cuts.filter((c) => c.kind === 'gap').map((c) => holeKey(c.at)));
  return (
    path.every((p) => !drilled.has(holeKey(p))) &&
    path.slice(0, -1).every((p) => !gaps.has(holeKey(p)))
  );
}

/**
 * Gap cuts (without ids) that separate the opposite pins of a two-row
 * component, one per strip that still connects them. The cut sits in the
 * middle between the rows. Empty if the strips run parallel to the pin rows.
 */
export function icCutPositions(doc: BoardDocument, component: ComponentInstance): GridPos[] {
  const cuts: GridPos[] = [];
  for (const { a, b } of oppositePins(component)) {
    if (!connectedByStrip(doc, a.pos, b.pos)) {
      continue;
    }
    const path = stripPath(doc.board, a.pos, b.pos);
    const at = path?.[Math.floor((path.length - 2) / 2)];
    if (at) {
      cuts.push(at);
    }
  }
  return cuts;
}

/**
 * Adds the cuts between the pin rows of the given components (see
 * `icCutPositions`). Returns the same document if nothing needs cutting.
 */
export function cutStripsUnderIcs(
  doc: BoardDocument,
  componentIds: readonly string[],
  newId: () => string,
): BoardDocument {
  const ids = new Set(componentIds);
  const added: Cut[] = [];
  const seen = new Set<string>();
  for (const c of doc.components) {
    if (!ids.has(c.id)) {
      continue;
    }
    for (const at of icCutPositions(doc, c)) {
      if (!seen.has(holeKey(at))) {
        seen.add(holeKey(at));
        added.push({ id: newId(), kind: 'gap', at });
      }
    }
  }
  return added.length === 0 ? doc : { ...doc, cuts: [...doc.cuts, ...added] };
}

/** Whether a component has two pin rows whose strips could need cutting. */
export function needsIcCuts(doc: BoardDocument, component: ComponentInstance): boolean {
  return icCutPositions(doc, component).length > 0;
}

/** Also used as translation key (`check.<kind>`). */
export type LayoutHintKind = 'ic-rows-shorted';

export interface LayoutHint {
  readonly kind: LayoutHintKind;
  readonly componentId: string;
  readonly pinIds: readonly string[];
}

/**
 * Opposite pins of a DIP that share a strip without a cut between the rows:
 * almost always a forgotten cut.
 */
export function icRowsShorted(doc: BoardDocument): LayoutHint[] {
  const hints: LayoutHint[] = [];
  for (const c of doc.components) {
    for (const { a, b } of oppositePins(c)) {
      if (connectedByStrip(doc, a.pos, b.pos)) {
        hints.push({ kind: 'ic-rows-shorted', componentId: c.id, pinIds: [a.pinId, b.pinId] });
      }
    }
  }
  return hints;
}

/** All layout hints of a document, in a stable order. */
export function checkLayout(doc: BoardDocument): LayoutHint[] {
  return icRowsShorted(doc);
}
