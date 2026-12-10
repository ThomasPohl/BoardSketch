import type { CustomFootprint, ParamValues, PinDef } from './footprint';
import type { GridPos, Rotation } from './grid';
import type { ReferenceNetlist } from './reference';

export type Side = 'top' | 'bottom';
export type StripDirection = 'horizontal' | 'vertical';

/**
 * Copper pattern on the bottom side:
 * - `stripboard`: one strip per row (or column), cut where needed
 * - `perfboard`: single pads, connected by solder bridges and wires
 * - `tripad`: strips of three holes
 * - `breadboard`: columns of five holes on both sides of a channel, plus power rails
 * - `busboard`: blocks of three holes with a bus along each side and large pads in
 *   the corners (made for 17 × 19 holes, see `BOARD_TYPE_SIZES`)
 */
export type BoardType = 'stripboard' | 'perfboard' | 'tripad' | 'breadboard' | 'busboard';

/** A straight piece of copper that joins all holes from `from` to `to` (inclusive). */
export interface CopperStrip {
  readonly from: GridPos;
  readonly to: GridPos;
}

export interface Board {
  readonly cols: number;
  readonly rows: number;
  /** The copper strips follow from the type, size and direction (see `boardStrips`). */
  readonly type: BoardType;
  /**
   * Direction of the strips (stripboard, tripad, the blocks of a busboard) or of
   * the power rails (breadboard). Also the preferred orientation for new parts.
   */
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
  /**
   * Concrete part for the schematic pinout, e.g. `bc547` for a TO-92 (`PartDef.id`).
   * Unset: recognised from the value, otherwise a generic symbol is used.
   * `none` forces the generic symbol. Never affects pins, nets or the layout.
   */
  readonly part?: string;
  /**
   * The layout optimizer never moves a fixed part (and keeps the board origin,
   * so it stays on the same hole). Has no effect on pins, nets or the layout.
   */
  readonly fixed?: true;
}

/** Break in a copper strip. */
export type Cut =
  /** Drilled: copper around the hole removed. */
  | { readonly id: string; readonly kind: 'hole'; readonly at: GridPos }
  /** Knife cut between `at` and the next hole along its strip. */
  | { readonly id: string; readonly kind: 'gap'; readonly at: GridPos };

export interface Wire {
  readonly id: string;
  readonly from: GridPos;
  readonly to: GridPos;
  /** top = jumper wire (occupies holes), bottom = solder bridge on the copper side (does not). */
  readonly side: Side;
  readonly color?: string;
  /**
   * Solder blob: a drop of solder joining two orthogonally adjacent holes on the
   * copper side, no wire. Only with `side: 'bottom'` and adjacent ends (see `toggleBlob`).
   */
  readonly blob?: true;
}

export interface BoardDocument {
  readonly board: Board;
  readonly components: readonly ComponentInstance[];
  readonly wires: readonly Wire[];
  readonly cuts: readonly Cut[];
  /** Netlist of the schematic the board is checked against (e.g. imported from KiCad). */
  readonly reference?: ReferenceNetlist;
  /** Footprints drawn by the user; only stored when there are any. */
  readonly footprints?: readonly CustomFootprint[];
}

export function createEmptyDocument(board: Board): BoardDocument {
  return { board, components: [], wires: [], cuts: [] };
}
