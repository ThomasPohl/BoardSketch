import {
  type BoardDocument,
  builtinLibrary,
  checkLayout,
  compareWithReference,
  type DerivedModel,
  derive,
  extractNetlist,
  type LayoutHint,
  layoutSchematic,
  type Netlist,
  type ReferenceCheck,
  type SchematicLayout,
} from '@board-sketch/core';
import { useDocument } from './documentStore';
import { useUiStore } from './uiStore';

/*
 * Documents are immutable, so a document object identifies one version: data derived from it is
 * computed once and shared by every component that shows it (instead of once per hook instance).
 * The caches hold their entries weakly, old versions are dropped with the document.
 */

/** Returns the cached value for `doc`, computing it on first use. */
function cached<T>(cache: WeakMap<BoardDocument, T>, doc: BoardDocument, compute: () => T): T {
  if (cache.has(doc)) {
    return cache.get(doc) as T;
  }
  const value = compute();
  cache.set(doc, value);
  return value;
}

const models = new WeakMap<BoardDocument, DerivedModel>();
const netlists = new WeakMap<BoardDocument, Netlist>();
const hints = new WeakMap<BoardDocument, readonly LayoutHint[]>();
const references = new WeakMap<BoardDocument, ReferenceCheck | null>();
interface SchematicEntry {
  readonly labelFromPins: number;
  readonly layout: SchematicLayout;
}
const schematics = new WeakMap<BoardDocument, SchematicEntry>();

/** Occupancy, conflicts and nets of a document version. */
export function derivedOf(doc: BoardDocument): DerivedModel {
  return cached(models, doc, () => derive(doc, builtinLibrary));
}

/** Netlist (net and pin names) of a document version. */
export function netlistOf(doc: BoardDocument): Netlist {
  return cached(netlists, doc, () => extractNetlist(doc, derivedOf(doc)));
}

/** Layout checks of a document version. */
export function layoutHintsOf(doc: BoardDocument): readonly LayoutHint[] {
  return cached(hints, doc, () => checkLayout(doc, derivedOf(doc)));
}

/** Comparison with the imported reference netlist, `null` without one. */
export function referenceCheckOf(doc: BoardDocument): ReferenceCheck | null {
  return cached(references, doc, () =>
    doc.reference ? compareWithReference(doc, derivedOf(doc), doc.reference) : null,
  );
}

/** Schematic of a document version; only the most recent label setting is kept per version. */
export function schematicOf(doc: BoardDocument, labelFromPins: number): SchematicLayout {
  const entry = schematics.get(doc);
  if (entry?.labelFromPins === labelFromPins) {
    return entry.layout;
  }
  const layout = layoutSchematic(doc, derivedOf(doc), { maxWiredPins: labelFromPins - 1 });
  schematics.set(doc, { labelFromPins, layout });
  return layout;
}

/** Occupancy, conflicts and nets of the current document. */
export function useDerived(): DerivedModel {
  return derivedOf(useDocument());
}

/** Schematic derived from the board (computed only while a schematic is shown). */
export function useSchematic(): SchematicLayout {
  const doc = useDocument();
  const labelFromPins = useUiStore((s) => s.labelFromPins);
  return schematicOf(doc, labelFromPins);
}

/** Comparison with the imported reference netlist, if the document has one. */
export function useReferenceCheck(): ReferenceCheck | null {
  return referenceCheckOf(useDocument());
}

/** Netlist of the current document. */
export function useNetlist(): Netlist {
  return netlistOf(useDocument());
}

/** Layout checks of the current document. */
export function useLayoutHints(): readonly LayoutHint[] {
  return layoutHintsOf(useDocument());
}

/** Random id for new document items. */
export const newId = (): string => crypto.randomUUID();
