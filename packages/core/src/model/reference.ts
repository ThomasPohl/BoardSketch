/*
 * Reference netlist stored in the document as the target for the board.
 * Read from KiCad files in `reference/kicad.ts`, or captured from the board
 * itself in `reference/capture.ts` (to rework a finished layout).
 */

/** A netlist from a schematic tool, used as the target for the board. */
export interface ReferenceNetlist {
  /** Design source (schematic file name), for display. */
  readonly source?: string;
  /** ISO timestamp, set when the reference was captured from the board. */
  readonly capturedAt?: string;
  readonly components: readonly ReferenceComponent[];
  readonly nets: readonly ReferenceNet[];
}

export interface ReferenceComponent {
  /** Designator, e.g. "R1". */
  readonly ref: string;
  /**
   * Id of the board component, set when captured from the board. Matched
   * before the designator, so renaming a part is not a difference.
   */
  readonly id?: string;
  readonly value?: string;
  /** KiCad footprint, e.g. "Resistor_THT:R_Axial_…" (informational). */
  readonly footprint?: string;
}

export interface ReferenceNode {
  readonly ref: string;
  /** Pin number in the schematic symbol, e.g. "1" or "A". */
  readonly pin: string;
  /** Pin name in the schematic symbol, e.g. "K" or "GND", if given. */
  readonly pinfunction?: string;
}

export interface ReferenceNet {
  readonly name: string;
  readonly nodes: readonly ReferenceNode[];
}
