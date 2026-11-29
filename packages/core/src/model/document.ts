import type { ParamValues, PinDef } from './footprint';
import type { GridPos, Rotation } from './grid';

export type Side = 'top' | 'bottom';
export type StripDirection = 'horizontal' | 'vertical';

export interface Board {
  readonly cols: number;
  readonly rows: number;
  /** Applies to the whole board. */
  readonly stripDirection: StripDirection;
}

export interface ComponentInstance {
  /** UUID, stable across save/load. */
  readonly id: string;
  /** `FootprintDef.id` */
  readonly footprint: string;
  readonly params: ParamValues;
  /** Pin snapshot; authoritative for occupancy and nets. */
  readonly pins: readonly PinDef[];
  /** Position of the anchor (pin 1). */
  readonly position: GridPos;
  readonly rotation: Rotation;
  /** "R1" */
  readonly designator: string;
  /** "10k" */
  readonly value?: string;
}

/** Break in a copper strip. */
export type Cut =
  /** Drilled: copper around the hole removed. */
  | { readonly id: string; readonly kind: 'hole'; readonly at: GridPos }
  /** Knife cut between `at` and the next hole in strip direction. */
  | { readonly id: string; readonly kind: 'gap'; readonly at: GridPos };

export interface Wire {
  readonly id: string;
  readonly from: GridPos;
  readonly to: GridPos;
  /** top = jumper wire (occupies holes), bottom = solder bridge on the copper side (does not). */
  readonly side: Side;
  readonly color?: string;
}

export interface BoardDocument {
  readonly board: Board;
  readonly components: readonly ComponentInstance[];
  readonly wires: readonly Wire[];
  readonly cuts: readonly Cut[];
}

export function createEmptyDocument(board: Board): BoardDocument {
  return { board, components: [], wires: [], cuts: [] };
}
