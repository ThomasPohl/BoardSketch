import {
  builtinLibrary,
  compareWithReference,
  type DerivedModel,
  derive,
  layoutSchematic,
  type ReferenceCheck,
  type SchematicLayout,
} from '@board-sketch/core';
import { useMemo } from 'react';
import { useDocument } from './documentStore';
import { useUiStore } from './uiStore';

/** Occupancy, conflicts and nets of the current document (recomputed per document version). */
export function useDerived(): DerivedModel {
  const doc = useDocument();
  return useMemo(() => derive(doc, builtinLibrary), [doc]);
}

/** Schematic derived from the board (recomputed per document version, only while shown). */
export function useSchematic(): SchematicLayout {
  const doc = useDocument();
  const model = useDerived();
  const labelFromPins = useUiStore((s) => s.labelFromPins);
  return useMemo(
    () => layoutSchematic(doc, model, { maxWiredPins: labelFromPins - 1 }),
    [doc, model, labelFromPins],
  );
}

/** Comparison with the imported reference netlist, if the document has one. */
export function useReferenceCheck(): ReferenceCheck | null {
  const doc = useDocument();
  const model = useDerived();
  return useMemo(
    () => (doc.reference ? compareWithReference(doc, model, doc.reference) : null),
    [doc, model],
  );
}

/** Random id for new document items. */
export const newId = (): string => crypto.randomUUID();
