import type { GridPos } from './grid';

export type ParamValue = number | string;
export type ParamValues = Readonly<Record<string, ParamValue>>;

export interface PinDef {
  /** "1", "2", … or "A"/"K" for diodes. */
  readonly id: string;
  /** Optional pin name such as "GND" (user data, not translated). */
  readonly name?: string;
  /** Offset relative to the anchor (pin 1 sits at {0,0}), unrotated. */
  readonly offset: GridPos;
  /**
   * Pins of one part with the same group are connected inside the part, e.g.
   * the two pins of each side of a push button.
   */
  readonly internal?: string;
}

/**
 * How a closed shape is painted: `body` = component body (default),
 * `mark` = dark marking (cathode band, pin-1 dot, notch), `outline` = stroke only.
 */
export type ShapeStyle = 'body' | 'mark' | 'outline';

/** Colours of the resistor colour code (IEC 60062). */
export type BandColor =
  | 'silver'
  | 'gold'
  | 'black'
  | 'brown'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'violet'
  | 'grey'
  | 'white';

/**
 * Fixed fill colour of a closed shape, overriding the style's theme colour:
 * colour bands and typical body colours (beige carbon film, light blue metal film).
 * The app maps each id to a CSS class `color-<id>`.
 */
export type ShapeColor = BandColor | 'beige' | 'lightblue';

/** Body graphics in grid units; rotated together with the pins. */
export type BodyShape =
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly r?: number;
      readonly style?: ShapeStyle;
      readonly color?: ShapeColor;
    }
  | {
      readonly kind: 'circle';
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly style?: ShapeStyle;
      readonly color?: ShapeColor;
    }
  | {
      readonly kind: 'line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  /** Language-neutral marks only, e.g. "+". */
  | { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: string };

export interface ParamDef {
  /** Also used as translation key (`footprint.param.<key>`). */
  readonly key: string;
  readonly type: 'int' | 'enum';
  /** Display unit: `grid` values are hole steps (shown with their length in mm). */
  readonly unit?: 'grid' | 'mm' | 'W';
  readonly default: ParamValue;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly options?: readonly ParamValue[];
  /**
   * Whether the parameter matters when buying the part (default true).
   * False for e.g. the lead spacing of axial parts, which are bent to fit.
   */
  readonly purchase?: boolean;
}

export type FootprintCategory =
  | 'passive'
  | 'semiconductor'
  | 'ic'
  | 'connector'
  /** Switches, buttons, relays. */
  | 'electromechanical'
  /** Plug-in boards such as an Arduino Nano. */
  | 'module';

/** Schematic symbols a footprint can stand for on its own, without a chosen part. */
export type FootprintSymbol =
  | 'resistor'
  | 'capacitor'
  | 'capacitor-polarized'
  | 'potentiometer'
  | 'thermistor'
  | 'inductor'
  | 'crystal'
  | 'diode'
  | 'led';

export interface FootprintDef {
  /** Also used as translation key (`footprint.<id>.name`). Never change a published id. */
  readonly id: string;
  /** Name of a custom footprint (user data). Built-in footprints are named by translation. */
  readonly name?: string;
  readonly category: FootprintCategory;
  /** "R", "C", "U", … */
  readonly designatorPrefix: string;
  readonly params: readonly ParamDef[];
  /**
   * Whether a value is needed to buy the part (default true). False for parts
   * fully described by their parameters, such as pin headers.
   */
  readonly needsValue?: boolean;
  /*
   * Traits: what the rest of BoardSketch needs to know about this kind of
   * part. Modules read these instead of comparing footprint ids.
   */
  /** Values are resistances and compared as numbers (4k7 = 4.7k = 4700). */
  readonly valueKind?: 'resistance';
  /** Schematic symbol when no part is chosen; its pin ids must match the footprint's. */
  readonly symbol?: FootprintSymbol;
  /** Connector: schematic box with all pins on one side, exported as `Conn_01xNN`. */
  readonly connector?: boolean;
  /** Dual in-line package: the strips between its pin rows must be cut; fits an IC socket. */
  readonly dualInline?: boolean;
  /** Pure function from parameters to pins and body. */
  build(params: ParamValues): { pins: readonly PinDef[]; body: readonly BodyShape[] };
  /**
   * Optional extra graphics that depend on the value text (e.g. resistor
   * colour bands), drawn on top of the body. Must not change pins.
   */
  valueMarks?(params: ParamValues, value: string | undefined): readonly BodyShape[];
}

/**
 * A footprint drawn by the user and stored in the document, so files stay
 * self-contained. It has no parameters: pins and body are fixed.
 */
export interface CustomFootprint {
  /** Always starts with `custom:`, so it never clashes with a built-in id. */
  readonly id: string;
  /** User data, not translated. */
  readonly name: string;
  readonly category: FootprintCategory;
  /** "K", "U", … */
  readonly designatorPrefix: string;
  /** Pin 1 (the first pin) sits at {0,0}. */
  readonly pins: readonly PinDef[];
  readonly body: readonly BodyShape[];
}

/** Footprints by id. */
export type FootprintLibrary = ReadonlyMap<string, FootprintDef>;

export function createLibrary(defs: Iterable<FootprintDef>): FootprintLibrary {
  const lib = new Map<string, FootprintDef>();
  for (const def of defs) {
    if (lib.has(def.id)) {
      throw new Error(`Duplicate footprint id: ${def.id}`);
    }
    lib.set(def.id, def);
  }
  return lib;
}

/** Default value of every parameter, overridden by `overrides`. */
export function defaultParams(def: FootprintDef, overrides: ParamValues = {}): ParamValues {
  const params: Record<string, ParamValue> = {};
  for (const p of def.params) {
    params[p.key] = p.default;
  }
  return { ...params, ...overrides };
}

/**
 * Whether two pin lists are electrically identical: same pin ids at the same
 * offsets, independent of order. Pin names are ignored.
 */
export function samePins(a: readonly PinDef[], b: readonly PinDef[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const byId = new Map(a.map((p) => [p.id, p]));
  if (byId.size !== a.length || new Set(b.map((p) => p.id)).size !== b.length) {
    return false;
  }
  return b.every((p) => {
    const q = byId.get(p.id);
    return (
      q !== undefined &&
      q.offset.col === p.offset.col &&
      q.offset.row === p.offset.row &&
      q.internal === p.internal
    );
  });
}

/**
 * Reads a numeric parameter, falling back to the default and clamping it to
 * the allowed range or option list. Footprint `build` functions use this so
 * that invalid parameters can never produce broken geometry.
 */
export function numParam(def: ParamDef, params: ParamValues): number {
  const fallback = Number(def.default);
  const raw = Number(params[def.key] ?? fallback);
  let value = Number.isFinite(raw) ? raw : fallback;
  if (def.type === 'int') {
    value = Math.round(value);
  }
  if (def.min !== undefined) {
    value = Math.max(def.min, value);
  }
  if (def.max !== undefined) {
    value = Math.min(def.max, value);
  }
  if (def.options && !def.options.map(Number).includes(value)) {
    value = fallback;
  }
  return value;
}
