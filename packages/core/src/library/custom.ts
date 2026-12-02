import type { BoardDocument } from '../model/document';
import {
  type BodyShape,
  type CustomFootprint,
  createLibrary,
  type FootprintCategory,
  type FootprintDef,
  type FootprintLibrary,
  type PinDef,
} from '../model/footprint';
import { type GridPos, samePos } from '../model/grid';
import { builtinLibrary } from './builtin';

/*
 * Custom footprints: drawn by the user, stored in the document and used like
 * built-in ones. The pin snapshot of each placed component stays authoritative;
 * saving a changed footprint updates the snapshots in the same step.
 */

export const CUSTOM_PREFIX = 'custom:';

export const isCustomFootprint = (id: string): boolean => id.startsWith(CUSTOM_PREFIX);

/** A custom footprint as a library entry (no parameters, fixed pins and body). */
export function customFootprintDef(fp: CustomFootprint): FootprintDef {
  const built = { pins: fp.pins, body: fp.body };
  return {
    id: fp.id,
    name: fp.name,
    category: fp.category,
    designatorPrefix: fp.designatorPrefix,
    params: [],
    build: () => built,
  };
}

const libraries = new WeakMap<readonly CustomFootprint[], FootprintLibrary>();

/**
 * Built-in footprints plus the custom footprints of the document. Computed
 * once per footprint list, so the result can be used as a cache key.
 */
export function libraryOf(doc: Pick<BoardDocument, 'footprints'>): FootprintLibrary {
  const custom = doc.footprints;
  if (!custom || custom.length === 0) {
    return builtinLibrary;
  }
  let library = libraries.get(custom);
  if (!library) {
    library = createLibrary([...builtinLibrary.values(), ...custom.map(customFootprintDef)]);
    libraries.set(custom, library);
  }
  return library;
}

/** Whether any component of the document uses the footprint. */
export function isFootprintUsed(doc: BoardDocument, id: string): boolean {
  return doc.components.some((c) => c.footprint === id);
}

/**
 * Adds a custom footprint or replaces the one with the same id. Placed
 * components of that footprint get the new pins, so nothing becomes outdated.
 * The footprint is normalised first (pin 1 at the origin).
 */
export function saveCustomFootprint(doc: BoardDocument, footprint: CustomFootprint): BoardDocument {
  const fp = normalizeFootprint(footprint);
  const list = doc.footprints ?? [];
  const exists = list.some((f) => f.id === fp.id);
  return {
    ...doc,
    footprints: exists ? list.map((f) => (f.id === fp.id ? fp : f)) : [...list, fp],
    components: doc.components.map((c) => (c.footprint === fp.id ? { ...c, pins: fp.pins } : c)),
  };
}

/** Removes an unused custom footprint; a footprint in use is kept (same document). */
export function removeCustomFootprint(doc: BoardDocument, id: string): BoardDocument {
  const list = doc.footprints ?? [];
  if (isFootprintUsed(doc, id) || !list.some((f) => f.id === id)) {
    return doc;
  }
  const rest = list.filter((f) => f.id !== id);
  if (rest.length > 0) {
    return { ...doc, footprints: rest };
  }
  const { footprints: _gone, ...withoutFootprints } = doc;
  return withoutFootprints;
}

// --- Editing ---------------------------------------------------------------

/** Starting point for a new footprint: two pins four holes apart, no body. */
export function newCustomFootprint(id: string, name: string): CustomFootprint {
  return {
    id: id.startsWith(CUSTOM_PREFIX) ? id : `${CUSTOM_PREFIX}${id}`,
    name,
    category: 'electromechanical',
    designatorPrefix: 'X',
    pins: [
      { id: '1', offset: { col: 0, row: 0 } },
      { id: '2', offset: { col: 0, row: 4 } },
    ],
    body: [],
  };
}

const moveShape = (s: BodyShape, dx: number, dy: number): BodyShape => {
  switch (s.kind) {
    case 'rect':
      return { ...s, x: s.x + dx, y: s.y + dy };
    case 'circle':
      return { ...s, cx: s.cx + dx, cy: s.cy + dy };
    case 'line':
      return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
    case 'text':
      return { ...s, x: s.x + dx, y: s.y + dy };
  }
};

/**
 * Moves pins and body so that pin 1 (the first pin) is at the origin, the
 * anchor every placed component turns around. Unchanged if it already is.
 */
export function normalizeFootprint(fp: CustomFootprint): CustomFootprint {
  const first = fp.pins[0];
  if (!first || (first.offset.col === 0 && first.offset.row === 0)) {
    return fp;
  }
  const dx = 0 - first.offset.col;
  const dy = 0 - first.offset.row;
  return {
    ...fp,
    pins: fp.pins.map((p) => ({
      ...p,
      offset: { col: p.offset.col + dx, row: p.offset.row + dy },
    })),
    body: fp.body.map((s) => moveShape(s, dx, dy)),
  };
}

/** Smallest positive number not yet used as a pin id. */
export function nextPinId(pins: readonly PinDef[]): string {
  const used = new Set(pins.map((p) => p.id));
  let n = 1;
  while (used.has(String(n))) {
    n++;
  }
  return String(n);
}

/** Adds a pin at `at`, or removes the pin that is there. */
export function togglePin(fp: CustomFootprint, at: GridPos): CustomFootprint {
  const existing = fp.pins.find((p) => samePos(p.offset, at));
  return existing
    ? { ...fp, pins: fp.pins.filter((p) => p !== existing) }
    : { ...fp, pins: [...fp.pins, { id: nextPinId(fp.pins), offset: at }] };
}

/** Why a footprint cannot be saved yet; translated in the app. */
export type FootprintProblem =
  | 'no-name'
  | 'no-pins'
  | 'invalid-prefix'
  | 'empty-pin-id'
  | 'duplicate-pin-id'
  | 'duplicate-pin-position';

/** Designator prefixes are letters only, so designators can be numbered (K1, K2 …). */
const PREFIX = /^[A-Za-z]{1,8}$/;

export function footprintProblems(fp: CustomFootprint): FootprintProblem[] {
  const problems: FootprintProblem[] = [];
  if (fp.name.trim() === '') {
    problems.push('no-name');
  }
  if (fp.pins.length === 0) {
    problems.push('no-pins');
  }
  if (!PREFIX.test(fp.designatorPrefix)) {
    problems.push('invalid-prefix');
  }
  const ids = fp.pins.map((p) => p.id.trim());
  if (ids.some((id) => id === '')) {
    problems.push('empty-pin-id');
  }
  if (new Set(ids).size !== ids.length) {
    problems.push('duplicate-pin-id');
  }
  if (new Set(fp.pins.map((p) => `${p.offset.col},${p.offset.row}`)).size !== fp.pins.length) {
    problems.push('duplicate-pin-position');
  }
  return problems;
}

export const FOOTPRINT_CATEGORIES: readonly FootprintCategory[] = [
  'passive',
  'semiconductor',
  'ic',
  'connector',
  'electromechanical',
  'module',
];
