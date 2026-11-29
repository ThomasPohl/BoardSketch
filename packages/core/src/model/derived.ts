import type { GridPos, HoleKey } from './grid';

export type Occupant =
  | { readonly kind: 'pin'; readonly componentId: string; readonly pinId: string }
  | { readonly kind: 'wire'; readonly wireId: string; readonly end: 'from' | 'to' };

/** Also used as translation key (`conflict.<kind>`). */
export type ConflictKind = 'multi-occupied' | 'pin-on-drilled-hole' | 'off-board';

export interface Conflict {
  readonly kind: ConflictKind;
  readonly holes: readonly GridPos[];
  readonly occupants: readonly Occupant[];
}

export interface Net {
  /** Only valid within one derivation. */
  readonly id: number;
  readonly holes: readonly GridPos[];
  readonly pins: readonly { readonly componentId: string; readonly pinId: string }[];
  /** Wires (both sides) connecting holes of this net. */
  readonly wires: readonly string[];
}

export interface DerivedModel {
  readonly occupancy: ReadonlyMap<HoleKey, readonly Occupant[]>;
  readonly conflicts: readonly Conflict[];
  readonly nets: readonly Net[];
  readonly netOfHole: ReadonlyMap<HoleKey, number>;
  /** Component ids whose pin snapshot differs from the library. */
  readonly outdatedComponents: readonly string[];
  /** Component ids referencing an unknown footprint id. */
  readonly unknownFootprints: readonly string[];
}
