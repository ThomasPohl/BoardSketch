import {
  builtinLibrary,
  type DerivedModel,
  derive,
  layoutSchematic,
  type SchematicLayout,
} from '@board-sketch/core';
import { useMemo } from 'react';
import { useDocument } from './documentStore';

/** Occupancy, conflicts and nets of the current document (recomputed per document version). */
export function useDerived(): DerivedModel {
  const doc = useDocument();
  return useMemo(() => derive(doc, builtinLibrary), [doc]);
}

/** Schematic derived from the board (recomputed per document version, only while shown). */
export function useSchematic(): SchematicLayout {
  const doc = useDocument();
  const model = useDerived();
  return useMemo(() => layoutSchematic(doc, model), [doc, model]);
}

/** Random id for new document items. */
export const newId = (): string => crypto.randomUUID();
