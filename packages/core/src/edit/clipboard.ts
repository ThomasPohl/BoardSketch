import { validateItems } from '../file/format';
import type { BoardDocument, ComponentInstance, Cut, Wire } from '../model/document';
import type { CustomFootprint } from '../model/footprint';
import { addPos, type GridPos } from '../model/grid';
import {
  EMPTY_SELECTION,
  nextDesignator,
  rotateItems,
  type Selection,
  selectionPoints,
} from './actions';

/*
 * Copy and paste: a fragment holds copies of components, wires and cuts with
 * positions relative to the top-left corner of the copied items, so it can be
 * dropped anywhere, in this or another document.
 */

export const FRAGMENT_FORMAT = 'boardsketch-fragment';
export const FRAGMENT_VERSION = 1;

export interface Fragment {
  readonly format: typeof FRAGMENT_FORMAT;
  readonly version: typeof FRAGMENT_VERSION;
  readonly components: readonly ComponentInstance[];
  readonly wires: readonly Wire[];
  readonly cuts: readonly Cut[];
  /** Custom footprints of the copied components, so they can be pasted into another document. */
  readonly footprints?: readonly CustomFootprint[];
}

export function isFragmentEmpty(f: Fragment): boolean {
  return f.components.length === 0 && f.wires.length === 0 && f.cuts.length === 0;
}

/** Copies the selected items, moved so that their top-left point is at {0, 0}. */
export function copyItems(doc: BoardDocument, s: Selection): Fragment {
  const points = selectionPoints(doc, s);
  const origin = {
    col: points.length > 0 ? -Math.min(...points.map((p) => p.col)) : 0,
    row: points.length > 0 ? -Math.min(...points.map((p) => p.row)) : 0,
  };
  const c = new Set(s.components);
  const w = new Set(s.wires);
  const k = new Set(s.cuts);
  const used = new Set(doc.components.filter((x) => c.has(x.id)).map((x) => x.footprint));
  const footprints = (doc.footprints ?? []).filter((f) => used.has(f.id));
  return {
    format: FRAGMENT_FORMAT,
    version: FRAGMENT_VERSION,
    components: doc.components
      .filter((x) => c.has(x.id))
      .map((x) => ({ ...x, position: addPos(x.position, origin) })),
    wires: doc.wires
      .filter((x) => w.has(x.id))
      .map((x) => ({ ...x, from: addPos(x.from, origin), to: addPos(x.to, origin) })),
    cuts: doc.cuts.filter((x) => k.has(x.id)).map((x) => ({ ...x, at: addPos(x.at, origin) })),
    ...(footprints.length > 0 ? { footprints } : {}),
  };
}

/**
 * Rotates a fragment 90° clockwise and moves it back to the origin, so the
 * paste preview turns around the pointer like a single part.
 */
export function rotateFragment(f: Fragment): Fragment {
  const doc: BoardDocument = {
    board: { cols: 1, rows: 1, type: 'stripboard', stripDirection: 'horizontal' },
    components: f.components,
    wires: f.wires,
    cuts: f.cuts,
    ...(f.footprints ? { footprints: f.footprints } : {}),
  };
  const all: Selection = {
    components: f.components.map((x) => x.id),
    wires: f.wires.map((x) => x.id),
    cuts: f.cuts.map((x) => x.id),
  };
  return copyItems(rotateItems(doc, all), all);
}

/** Designator prefix and number, e.g. `R12` → R. Undefined for free-form names. */
const numbered = (designator: string) => /^([A-Za-z]+)\d+$/.exec(designator)?.[1];

export interface PasteResult {
  readonly doc: BoardDocument;
  /** The pasted items, to select them. */
  readonly selection: Selection;
}

/**
 * Inserts a fragment with its origin at `offset`. All items get new ids;
 * numbered designators are renumbered to the next free ones (R7, R8 …),
 * values and parameters are kept. An empty fragment changes nothing.
 */
export function pasteItems(
  doc: BoardDocument,
  fragment: Fragment,
  offset: GridPos,
  newId: () => string,
): PasteResult {
  if (isFragmentEmpty(fragment)) {
    return { doc, selection: EMPTY_SELECTION };
  }
  // Custom footprints the document does not have yet; its own versions win.
  const known = new Set((doc.footprints ?? []).map((f) => f.id));
  const missing = (fragment.footprints ?? []).filter((f) => !known.has(f.id));
  let next: BoardDocument =
    missing.length > 0 ? { ...doc, footprints: [...(doc.footprints ?? []), ...missing] } : doc;
  const components: ComponentInstance[] = [];
  for (const c of fragment.components) {
    const prefix = numbered(c.designator);
    const designator = prefix ? nextDesignator(next, prefix) : c.designator;
    const copy = { ...c, id: newId(), designator, position: addPos(c.position, offset) };
    components.push(copy);
    next = { ...next, components: [...next.components, copy] };
  }
  const wires = fragment.wires.map((w) => ({
    ...w,
    id: newId(),
    from: addPos(w.from, offset),
    to: addPos(w.to, offset),
  }));
  const cuts = fragment.cuts.map((k) => ({ ...k, id: newId(), at: addPos(k.at, offset) }));
  return {
    doc: { ...next, wires: [...doc.wires, ...wires], cuts: [...doc.cuts, ...cuts] },
    selection: {
      components: components.map((x) => x.id),
      wires: wires.map((x) => x.id),
      cuts: cuts.map((x) => x.id),
    },
  };
}

/** Clipboard text of a fragment. */
export function serializeFragment(f: Fragment): string {
  return JSON.stringify(f);
}

/**
 * Reads a fragment from clipboard text, validating it like a file.
 * Returns null for anything that is not a valid fragment.
 */
export function parseFragment(text: string): Fragment | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const o = raw as Record<string, unknown>;
  if (o.format !== FRAGMENT_FORMAT || o.version !== FRAGMENT_VERSION) {
    return null;
  }
  try {
    return { format: FRAGMENT_FORMAT, version: FRAGMENT_VERSION, ...validateItems(o) };
  } catch {
    return null;
  }
}
