import type { Point } from '../model/geometry';
import type { Netlist } from './netlist';
import type { Dir, SchematicShape } from './symbols';

export interface SchematicRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PlacedPin {
  /** Footprint pin id. */
  readonly id: string;
  readonly at: Point;
  readonly dir: Dir;
  /** Derived net id, if the pin is connected to other pins. */
  readonly netId?: number;
}

export interface PlacedText {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly role: 'designator' | 'value';
}

export interface PlacedSymbol {
  readonly componentId: string;
  readonly symbolId: string;
  /** Generic box because the pinout is not known. */
  readonly generic: boolean;
  /** Absolute coordinates. */
  readonly shapes: readonly SchematicShape[];
  readonly pins: readonly PlacedPin[];
  readonly texts: readonly PlacedText[];
  /** Body and pins, without texts. */
  readonly box: SchematicRect;
}

/** One straight, axis-parallel wire segment. */
export interface SchematicWire {
  readonly netId: number;
  readonly from: Point;
  readonly to: Point;
}

/** Net label or power symbol attached at `at`, pointing away from the pin in `dir`. */
export interface NetLabel {
  readonly netId: number;
  readonly name: string;
  readonly at: Point;
  readonly dir: Dir;
  readonly kind: 'gnd' | 'supply' | 'label';
}

export interface SchematicLayout {
  readonly symbols: readonly PlacedSymbol[];
  readonly wires: readonly SchematicWire[];
  readonly labels: readonly NetLabel[];
  readonly junctions: readonly { readonly netId: number; readonly at: Point }[];
  readonly noConnects: readonly {
    readonly componentId: string;
    readonly pinId: string;
    readonly at: Point;
  }[];
  readonly bounds: SchematicRect;
  readonly netlist: Netlist;
}

export interface SchematicOptions {
  /** Signal nets with more pins get labels instead of wires (default 6). */
  readonly maxWiredPins?: number;
  /** Schematic units per board hole for the initial placement (default 3). */
  readonly scale?: number;
}
