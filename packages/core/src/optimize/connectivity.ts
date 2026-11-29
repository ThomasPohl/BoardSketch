import { derive } from '../derive/derive';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument } from '../model/document';

/*
 * The circuit of a board is the partition of its pins into nets. Everything
 * the optimizer does must leave that partition untouched, so it is reduced to
 * a comparable string here.
 */

const SEPARATOR = '\u0000';

/**
 * Canonical form of the pin-to-net partition: pins that share a net are
 * grouped, groups and the pins in them are sorted. Two documents have the
 * same circuit exactly when their keys are equal. Nets without pins and the
 * hole positions of the pins do not matter.
 */
export function connectivityKey(model: DerivedModel): string {
  return model.nets
    .filter((net) => net.pins.length > 0)
    .map((net) =>
      net.pins
        .map((p) => `${p.componentId}${SEPARATOR}${p.pinId}`)
        .sort()
        .join('|'),
    )
    .sort()
    .join('\n');
}

/** Whether two documents connect the same pins with each other. */
export function sameCircuit(a: BoardDocument, b: BoardDocument): boolean {
  return connectivityKey(derive(a)) === connectivityKey(derive(b));
}
