import type { BoardDocument } from '../model/document';
import type { ReferenceNetlist } from '../model/reference';

/** Stores (or with `undefined` removes) the reference netlist of a document. */
export function setReference(
  doc: BoardDocument,
  reference: ReferenceNetlist | undefined,
): BoardDocument {
  if (reference === doc.reference) {
    return doc;
  }
  const { reference: _old, ...rest } = doc;
  return reference ? { ...rest, reference } : rest;
}
