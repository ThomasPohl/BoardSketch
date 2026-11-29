import { builtinLibrary, type DerivedModel, derive } from '@board-sketch/core';
import { useMemo } from 'react';
import { useDocument } from './documentStore';

/** Occupancy, conflicts and nets of the current document (recomputed per document version). */
export function useDerived(): DerivedModel {
  const doc = useDocument();
  return useMemo(() => derive(doc, builtinLibrary), [doc]);
}

/** Random id for new document items. */
export const newId = (): string => crypto.randomUUID();
