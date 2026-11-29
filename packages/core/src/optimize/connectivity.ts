import { derive } from '../derive/derive';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument } from '../model/document';

/*
 * The circuit of a board is the partition of its pins into nets. Everything
 * the optimizer does must leave that partition untouched, so it is reduced to
 * a comparable string here.
 */

const SEPARATOR = '\u0000';

/** A pin of a component. */
export interface CircuitPin {
  readonly componentId: string;
  readonly pinId: string;
}

/** Groups of pins that are connected, including pins that are alone. */
export type PinGroups = readonly (readonly CircuitPin[])[];

/** The pins of every net that has any, i.e. the circuit of a derived board. */
export function pinGroups(model: DerivedModel): PinGroups {
  return model.nets.filter((net) => net.pins.length > 0).map((net) => net.pins);
}

/**
 * Canonical form of a pin partition: groups and the pins in them are sorted.
 * Two partitions are equal exactly when their keys are equal.
 */
export function partitionKey(groups: PinGroups): string {
  return groups
    .map((pins) =>
      pins
        .map((p) => `${p.componentId}${SEPARATOR}${p.pinId}`)
        .sort()
        .join('|'),
    )
    .sort()
    .join('\n');
}

/**
 * Canonical form of the pin-to-net partition of a derived board. Two
 * documents have the same circuit exactly when their keys are equal. Nets
 * without pins and the hole positions of the pins do not matter.
 */
export function connectivityKey(model: DerivedModel): string {
  return partitionKey(pinGroups(model));
}

/** Whether two documents connect the same pins with each other. */
export function sameCircuit(a: BoardDocument, b: BoardDocument): boolean {
  return connectivityKey(derive(a)) === connectivityKey(derive(b));
}
