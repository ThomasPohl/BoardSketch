import {
  type BodyShape,
  createLibrary,
  type FootprintDef,
  type FootprintLibrary,
  numParam,
  type ParamDef,
  type ParamValues,
  type PinDef,
} from '../model/footprint';
import { GRID_PITCH_MM } from '../model/grid';
import { type BandCount, colorCodeOf } from './resistor-code';

/*
 * Built-in footprints.
 *
 * Conventions:
 * - Pin 1 (the first pin) is the anchor at {0,0}.
 * - Unrotated, pins run downwards (+row), i.e. across horizontal strips, so a
 *   freshly placed part does not short itself on the default board.
 * - Never change the pins of a published id; add a new id instead
 *   (pin snapshots in saved files are compared against the library).
 */

const pin = (id: string, col: number, row: number): PinDef => ({ id, offset: { col, row } });

/** Radius in grid units for a diameter in millimetres. */
const mmRadius = (diameterMm: number) => diameterMm / GRID_PITCH_MM / 2;

/** Two-lead axial body between pins at (0,0) and (0,pitch). */
function axialBody(pitch: number, length: number, width: number): BodyShape[] {
  const len = Math.min(length, pitch - 0.9);
  const y0 = (pitch - len) / 2;
  return [
    { kind: 'line', x1: 0, y1: 0, x2: 0, y2: y0 },
    { kind: 'line', x1: 0, y1: y0 + len, x2: 0, y2: pitch },
    { kind: 'rect', x: -width / 2, y: y0, w: width, h: len, r: width / 3 },
  ];
}

// --- Parameters -----------------------------------------------------------

const axialPitch: ParamDef = {
  key: 'pitch',
  type: 'int',
  unit: 'grid',
  default: 4,
  min: 3,
  max: 10,
  purchase: false,
};
const radialPitch: ParamDef = {
  key: 'pitch',
  type: 'int',
  unit: 'grid',
  default: 2,
  min: 1,
  max: 4,
};
const elkoDiameter: ParamDef = {
  key: 'diameter',
  type: 'enum',
  unit: 'mm',
  default: 6.3,
  options: [4, 5, 6.3, 8, 10, 12.5, 16],
};
const ledSize: ParamDef = { key: 'size', type: 'enum', unit: 'mm', default: 5, options: [3, 5] };
const dipPins: ParamDef = {
  key: 'pins',
  type: 'enum',
  default: 8,
  options: [4, 6, 8, 14, 16, 18, 20, 22, 24, 28, 32, 40],
};
const dipRowSpacing: ParamDef = {
  key: 'rowSpacing',
  type: 'enum',
  unit: 'grid',
  default: 3,
  options: [3, 4, 6],
};
const esp32RowSpacing: ParamDef = {
  key: 'rowSpacing',
  type: 'enum',
  unit: 'grid',
  default: 10,
  options: [9, 10],
};
const headerPins: ParamDef = { key: 'pins', type: 'int', default: 4, min: 1, max: 40 };
const terminalPins: ParamDef = { key: 'pins', type: 'int', default: 2, min: 2, max: 12 };

// --- Footprints -----------------------------------------------------------

/** Resistor body sizes by power rating: length × diameter in mm (typical film resistors). */
const RESISTOR_BODY_MM: Readonly<Record<number, readonly [number, number]>> = {
  0.125: [3.3, 1.8],
  0.25: [6.3, 2.5],
  0.5: [9, 3.2],
  1: [11, 4.5],
  2: [15.5, 5],
};

/**
 * Pitch for the resistor. 1–2 holes means standing (one lead bent back over
 * the body), 3 and more lying. The range only grew from 3–10, so the pins of
 * files saved before stay the same.
 */
const resistorPitch: ParamDef = {
  key: 'pitch',
  type: 'int',
  unit: 'grid',
  default: 4,
  min: 1,
  max: 12,
  purchase: false,
};
const resistorPower: ParamDef = {
  key: 'power',
  type: 'enum',
  unit: 'W',
  default: 0.25,
  options: [0.125, 0.25, 0.5, 1, 2],
};
const resistorBands: ParamDef = { key: 'bands', type: 'enum', default: 4, options: [4, 5] };

/** Pitch up to which a resistor is drawn standing. */
export const RESISTOR_MAX_STANDING_PITCH = 2;

export interface ResistorGeometry {
  readonly mount: 'lying' | 'standing';
  /** Body length and diameter in grid units. */
  readonly length: number;
  readonly diameter: number;
  /** Whether the body fits the pitch with room to bend the leads. */
  readonly fits: boolean;
  /** Smallest lying pitch the body fits, in holes. */
  readonly minLyingPitch: number;
}

/** Body size and mounting of an axial resistor for the given parameters. */
export function resistorGeometry(params: ParamValues): ResistorGeometry {
  const pitch = numParam(resistorPitch, params);
  const [lenMm, diaMm] = RESISTOR_BODY_MM[numParam(resistorPower, params)] ?? [6.3, 2.5];
  const length = lenMm / GRID_PITCH_MM;
  const diameter = diaMm / GRID_PITCH_MM;
  // Lying: about 0.6 mm per side to bend the leads. Standing: the body must
  // not cover the other hole.
  const minLyingPitch = Math.max(3, Math.ceil(length + 0.5 - 1e-9));
  const standing = pitch <= RESISTOR_MAX_STANDING_PITCH;
  return {
    mount: standing ? 'standing' : 'lying',
    length,
    diameter,
    fits: standing ? diameter / 2 + 0.3 <= pitch : pitch >= minLyingPitch,
    minLyingPitch,
  };
}

/** Where the bands sit along the body (0 = pin 1 end, 1 = pin 2 end). */
const BAND_POSITIONS: Readonly<Record<BandCount, readonly number[]>> = {
  4: [0.2, 0.33, 0.46],
  5: [0.17, 0.29, 0.41, 0.53],
};

export const resistorAxial: FootprintDef = {
  id: 'resistor-axial',
  category: 'passive',
  designatorPrefix: 'R',
  valueKind: 'resistance',
  symbol: 'resistor',
  params: [resistorPitch, resistorPower, resistorBands],
  build(params) {
    const p = numParam(resistorPitch, params);
    const pins = [pin('1', 0, 0), pin('2', 0, p)];
    const g = resistorGeometry(params);
    const color = numParam(resistorBands, params) === 5 ? 'lightblue' : 'beige';
    if (g.mount === 'standing') {
      // Seen from above: the body stands on pin 1, the upper lead bends over to pin 2.
      return {
        pins,
        body: [
          { kind: 'line', x1: 0, y1: 0, x2: 0, y2: p },
          { kind: 'circle', cx: 0, cy: 0, r: g.diameter / 2, color },
        ],
      };
    }
    const y0 = (p - g.length) / 2;
    return {
      pins,
      body: [
        { kind: 'line', x1: 0, y1: 0, x2: 0, y2: Math.max(0, y0) },
        { kind: 'line', x1: 0, y1: Math.min(p, y0 + g.length), x2: 0, y2: p },
        {
          kind: 'rect',
          x: -g.diameter / 2,
          y: y0,
          w: g.diameter,
          h: g.length,
          r: g.diameter / 3,
          color,
        },
      ],
    };
  },
  valueMarks(params, value) {
    const g = resistorGeometry(params);
    const bands = numParam(resistorBands, params) === 5 ? 5 : 4;
    const code = colorCodeOf(value, bands);
    if (!code || g.mount === 'standing') {
      return [];
    }
    const p = numParam(resistorPitch, params);
    const y0 = (p - g.length) / 2;
    // Bands scale with small bodies but stay thin on large ones.
    const h = Math.min(g.length * 0.075, 0.2);
    const band = (at: number, color: (typeof code.value)[number]): BodyShape => ({
      kind: 'rect',
      x: -g.diameter / 2,
      y: y0 + at * g.length - h / 2,
      w: g.diameter,
      h,
      style: 'mark',
      color,
    });
    if (code.value.length === 1) {
      // zero-ohm link
      return [band(0.5, code.value[0] ?? 'black')];
    }
    const positions = BAND_POSITIONS[bands];
    return [
      ...code.value.map((c, i) => band(positions[i] ?? 0.5, c)),
      band(bands === 4 ? 0.8 : 0.82, code.tolerance),
    ];
  },
};

export const diodeAxial: FootprintDef = {
  id: 'diode-axial',
  category: 'semiconductor',
  designatorPrefix: 'D',
  symbol: 'diode',
  params: [axialPitch],
  build(params) {
    const p = numParam(axialPitch, params);
    const body = axialBody(p, 2.0, 0.75);
    const len = Math.min(2.0, p - 0.9);
    const bandY = (p + len) / 2 - 0.45;
    return {
      pins: [pin('A', 0, 0), pin('K', 0, p)],
      body: [...body, { kind: 'rect', x: -0.375, y: bandY, w: 0.75, h: 0.25, style: 'mark' }],
    };
  },
};

export const capacitorCeramic: FootprintDef = {
  id: 'capacitor-ceramic',
  category: 'passive',
  designatorPrefix: 'C',
  symbol: 'capacitor',
  params: [radialPitch],
  build(params) {
    const p = numParam(radialPitch, params);
    return {
      pins: [pin('1', 0, 0), pin('2', 0, p)],
      body: [{ kind: 'rect', x: -0.35, y: -0.45, w: 0.7, h: p + 0.9, r: 0.35 }],
    };
  },
};

export const capacitorElectrolytic: FootprintDef = {
  id: 'capacitor-electrolytic',
  category: 'passive',
  designatorPrefix: 'C',
  symbol: 'capacitor-polarized',
  params: [radialPitch, elkoDiameter],
  build(params) {
    const p = numParam(radialPitch, params);
    const r = mmRadius(numParam(elkoDiameter, params));
    const cy = p / 2;
    return {
      pins: [pin('+', 0, 0), pin('-', 0, p)],
      body: [
        // leads, visible when the pitch is larger than the can
        { kind: 'line', x1: 0, y1: 0, x2: 0, y2: cy },
        { kind: 'line', x1: 0, y1: cy, x2: 0, y2: p },
        { kind: 'circle', cx: 0, cy, r },
        { kind: 'text', x: 0.45, y: Math.max(0, cy - r * 0.55), text: '+' },
      ],
    };
  },
};

export const led: FootprintDef = {
  id: 'led',
  category: 'semiconductor',
  designatorPrefix: 'D',
  symbol: 'led',
  params: [ledSize],
  build(params) {
    const r = mmRadius(numParam(ledSize, params));
    const flatY = 0.5 + r * 0.85;
    const flatX = r * 0.53;
    return {
      pins: [pin('A', 0, 0), pin('K', 0, 1)],
      body: [
        { kind: 'circle', cx: 0, cy: 0.5, r },
        // flat side marks the cathode
        { kind: 'line', x1: -flatX, y1: flatY, x2: flatX, y2: flatY },
      ],
    };
  },
};

export const to92: FootprintDef = {
  id: 'to92',
  category: 'semiconductor',
  designatorPrefix: 'Q',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 1), pin('3', 0, 2)],
      body: [
        // One hole column wide and centred on the legs, so that a TO-92 fits
        // next to a pin header or another TO-92 in the neighbouring column.
        { kind: 'rect', x: -0.5, y: -0.45, w: 1.0, h: 2.9, r: 0.45 },
        // flat side
        { kind: 'line', x1: -0.5, y1: 0, x2: -0.5, y2: 2 },
      ],
    };
  },
};

/**
 * TO-220 standing upright (MOSFETs such as IRLZ44N, regulators, power
 * transistors). Legs in one row with 2.54 mm pitch; the metal tab is on the
 * right of the unrotated body (the back of the part).
 */
export const to220: FootprintDef = {
  id: 'to220',
  category: 'semiconductor',
  designatorPrefix: 'Q',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 1), pin('3', 0, 2)],
      body: [
        // 10 mm wide, 4.5 mm deep incl. tab
        { kind: 'rect', x: -0.6, y: -1, w: 1.25, h: 4, r: 0.05 },
        { kind: 'rect', x: 0.65, y: -1, w: 0.5, h: 4, style: 'mark' },
      ],
    };
  },
};

/** NTC body in grid units: at most about 5 mm long, about 2.3 mm wide. */
const NTC_MAX_LENGTH = mmRadius(5) * 2;
const NTC_WIDTH = 0.9;

/**
 * NTC thermistor (e.g. 10 k B3950), radial disc or epoxy bead. Pin ids are
 * plain numbers because an NTC has no polarity.
 */
export const ntc: FootprintDef = {
  id: 'ntc',
  category: 'passive',
  designatorPrefix: 'RT',
  valueKind: 'resistance',
  symbol: 'thermistor',
  params: [radialPitch],
  build(params) {
    const p = numParam(radialPitch, params);
    const pins = [pin('1', 0, 0), pin('2', 0, p)];
    if (p < 2) {
      // Too tight to lie between the holes: the body stands on pin 1 and
      // the other lead goes straight to pin 2, like a standing resistor.
      return {
        pins,
        body: [
          { kind: 'line', x1: 0, y1: 0, x2: 0, y2: p },
          { kind: 'circle', cx: 0, cy: 0, r: NTC_WIDTH / 2 },
        ],
      };
    }
    // Small resistor-like body between the holes with visible leads; the body
    // does not grow with the pitch (a typical disc/bead is about 5 mm).
    return {
      pins,
      body: [
        ...axialBody(p, NTC_MAX_LENGTH, NTC_WIDTH),
        { kind: 'text', x: 0, y: p / 2, text: 'ϑ' },
      ],
    };
  },
};

export const dip: FootprintDef = {
  id: 'dip',
  category: 'ic',
  designatorPrefix: 'U',
  dualInline: true,
  params: [dipPins, dipRowSpacing],
  build(params) {
    const n = numParam(dipPins, params);
    const s = numParam(dipRowSpacing, params);
    const half = n / 2;
    const pins: PinDef[] = [];
    // Top view, pin 1 top left, counter-clockwise.
    for (let i = 0; i < half; i++) {
      pins.push(pin(String(i + 1), 0, i));
    }
    for (let i = 0; i < half; i++) {
      pins.push(pin(String(half + i + 1), s, half - 1 - i));
    }
    return {
      pins,
      body: [
        { kind: 'rect', x: 0.35, y: -0.6, w: s - 0.7, h: half - 1 + 1.2, r: 0.1 },
        { kind: 'circle', cx: s / 2, cy: -0.6, r: 0.3, style: 'mark' },
        { kind: 'circle', cx: 0.75, cy: 0, r: 0.15, style: 'mark' },
      ],
    };
  },
};

export const pinHeader: FootprintDef = {
  id: 'pin-header',
  category: 'connector',
  designatorPrefix: 'J',
  connector: true,
  needsValue: false,
  params: [headerPins],
  build(params) {
    const n = numParam(headerPins, params);
    return {
      pins: Array.from({ length: n }, (_, i) => pin(String(i + 1), 0, i)),
      body: [
        { kind: 'rect', x: -0.5, y: -0.5, w: 1, h: n },
        { kind: 'rect', x: -0.42, y: -0.42, w: 0.84, h: 0.84, style: 'outline' },
      ],
    };
  },
};

export const terminalBlock: FootprintDef = {
  id: 'terminal-block',
  category: 'connector',
  designatorPrefix: 'J',
  connector: true,
  needsValue: false,
  params: [terminalPins],
  build(params) {
    const n = numParam(terminalPins, params);
    // 5.08 mm pitch = 2 holes
    const pins = Array.from({ length: n }, (_, i) => pin(String(i + 1), 0, 2 * i));
    return {
      pins,
      body: [
        { kind: 'rect', x: -1.3, y: -1, w: 2.6, h: 2 * (n - 1) + 2 },
        ...pins.map(
          (p): BodyShape => ({
            kind: 'circle',
            cx: -0.55,
            cy: p.offset.row,
            r: 0.45,
            style: 'outline',
          }),
        ),
      ],
    };
  },
};

export const trimmer: FootprintDef = {
  id: 'trimmer',
  category: 'passive',
  designatorPrefix: 'RV',
  valueKind: 'resistance',
  symbol: 'potentiometer',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 1), pin('3', 0, 2)],
      body: [
        { kind: 'rect', x: -0.75, y: -0.7, w: 1.5, h: 3.4, r: 0.1 },
        { kind: 'circle', cx: 0, cy: -0.25, r: 0.25, style: 'mark' },
      ],
    };
  },
};

/**
 * Panel potentiometer (e.g. 16 mm Alpha) with three legs in a row, 5.08 mm
 * apart. Pin 2 is the wiper; the body and shaft lie beside the legs.
 */
export const potentiometer: FootprintDef = {
  id: 'potentiometer',
  category: 'passive',
  designatorPrefix: 'RV',
  valueKind: 'resistance',
  symbol: 'potentiometer',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 2), pin('3', 0, 4)],
      body: [
        { kind: 'rect', x: 0.5, y: -1.15, w: 1.2, h: 6.3, r: 0.1 },
        { kind: 'circle', cx: 3.85, cy: 2, r: 3.15 },
        { kind: 'circle', cx: 3.85, cy: 2, r: 1.2, style: 'mark' },
      ],
    };
  },
};

/** Axial inductor or ferrite bead, lying like a resistor. */
export const inductorAxial: FootprintDef = {
  id: 'inductor-axial',
  category: 'passive',
  designatorPrefix: 'L',
  symbol: 'inductor',
  params: [axialPitch],
  build(params) {
    const p = numParam(axialPitch, params);
    return { pins: [pin('1', 0, 0), pin('2', 0, p)], body: axialBody(p, 2.6, 1.1) };
  },
};

/** HC-49 crystal (11 × 4.7 mm can, legs 4.88 mm apart = 2 holes). */
export const crystalHc49: FootprintDef = {
  id: 'crystal-hc49',
  category: 'passive',
  designatorPrefix: 'Y',
  symbol: 'crystal',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 2)],
      body: [{ kind: 'rect', x: -0.92, y: -1.17, w: 1.84, h: 4.34, r: 0.9 }],
    };
  },
};

/**
 * TO-126 power transistor (BD139/BD140 …) standing upright, legs in one row.
 * The metal side with the mounting hole faces right on the unrotated body.
 */
export const to126: FootprintDef = {
  id: 'to126',
  category: 'semiconductor',
  designatorPrefix: 'Q',
  params: [],
  build() {
    return {
      pins: [pin('1', 0, 0), pin('2', 0, 1), pin('3', 0, 2)],
      body: [
        // 8 mm wide, 2.7 mm deep
        { kind: 'rect', x: -0.5, y: -0.55, w: 1.05, h: 3.1, r: 0.05 },
        { kind: 'rect', x: 0.4, y: -0.55, w: 0.15, h: 3.1, style: 'mark' },
      ],
    };
  },
};

/**
 * Tactile push button 6 × 6 mm. The legs are 6.5 × 4.5 mm apart and fit 3 × 2
 * holes. Legs facing each other across the long side are connected inside the
 * button (1–2 and 3–4); pressing the button connects the two pairs.
 */
export const pushButton: FootprintDef = {
  id: 'push-button',
  category: 'electromechanical',
  designatorPrefix: 'SW',
  needsValue: false,
  params: [],
  build() {
    const leg = (id: string, col: number, row: number, side: string): PinDef => ({
      ...pin(id, col, row),
      internal: side,
    });
    return {
      pins: [leg('1', 0, 0, 'a'), leg('2', 3, 0, 'a'), leg('3', 0, 2, 'b'), leg('4', 3, 2, 'b')],
      body: [
        { kind: 'rect', x: 0.3, y: -0.2, w: 2.4, h: 2.4, r: 0.1 },
        { kind: 'circle', cx: 1.5, cy: 1, r: 0.7, style: 'mark' },
      ],
    };
  },
};

export const inductorRadial: FootprintDef = {
  id: 'inductor-radial',
  category: 'passive',
  designatorPrefix: 'L',
  symbol: 'inductor',
  params: [radialPitch],
  build(params) {
    const p = numParam(radialPitch, params);
    const r = Math.max(p / 2 + 0.45, 0.9);
    return {
      pins: [pin('1', 0, 0), pin('2', 0, p)],
      body: [
        { kind: 'circle', cx: 0, cy: p / 2, r },
        { kind: 'circle', cx: 0, cy: p / 2, r: r * 0.55, style: 'outline' },
      ],
    };
  },
};

/**
 * A plug-in module with two rows of `perRow` header pins, `spacing` holes
 * apart, numbered like a DIP (pin 1 top left, counter-clockwise; the USB
 * socket is at the bottom). Pins with the same `internal` group are connected
 * on the module (GND, RESET).
 */
function twoRowModule(
  perRow: number,
  spacing: number,
  internal: Readonly<Record<string, string>>,
  size: { readonly width: number; readonly length: number },
): { pins: PinDef[]; body: BodyShape[] } {
  const pins = Array.from({ length: 2 * perRow }, (_, i): PinDef => {
    const id = String(i + 1);
    const col = i < perRow ? 0 : spacing;
    const row = i < perRow ? i : 2 * perRow - 1 - i;
    const group = internal[id];
    return group ? { ...pin(id, col, row), internal: group } : pin(id, col, row);
  });
  const x = (spacing - size.width) / 2;
  const y = (perRow - 1 - size.length) / 2;
  const usb = 2.5;
  return {
    pins,
    body: [
      { kind: 'rect', x, y, w: size.width, h: size.length, r: 0.2 },
      { kind: 'rect', x: spacing / 2 - usb / 2, y: y + size.length - 1.2, w: usb, h: 1.6 },
      { kind: 'circle', cx: 0.75, cy: 0, r: 0.15, style: 'mark' },
    ],
  };
}

/** Arduino Nano (and clones): 2 × 15 pins, 15.24 mm apart. */
export const arduinoNano: FootprintDef = {
  id: 'arduino-nano',
  category: 'module',
  designatorPrefix: 'A',
  dualInline: true,
  needsValue: false,
  params: [],
  build() {
    // 18 × 43 mm; GND (4, 29) and RESET (3, 28) are connected on the board.
    const internal = { '3': 'reset', '28': 'reset', '4': 'gnd', '29': 'gnd' };
    return twoRowModule(15, 6, internal, { width: 7.1, length: 17 });
  },
};

/** ESP32 DevKit V1 with 30 pins (2 × 15); the row spacing differs between makers. */
export const esp32DevKit: FootprintDef = {
  id: 'esp32-devkit',
  category: 'module',
  designatorPrefix: 'A',
  dualInline: true,
  needsValue: false,
  params: [esp32RowSpacing],
  build(params) {
    const s = numParam(esp32RowSpacing, params);
    // 28 × 51 mm; both GND pins (14, 17) are connected on the board.
    return twoRowModule(15, s, { '14': 'gnd', '17': 'gnd' }, { width: s + 1, length: 20.2 });
  },
};

/** All built-in footprints, in the order shown in the part picker. */
export const BUILTIN_FOOTPRINTS: readonly FootprintDef[] = [
  resistorAxial,
  capacitorCeramic,
  capacitorElectrolytic,
  trimmer,
  potentiometer,
  ntc,
  inductorAxial,
  inductorRadial,
  crystalHc49,
  diodeAxial,
  led,
  to92,
  to126,
  to220,
  dip,
  pinHeader,
  terminalBlock,
  pushButton,
  arduinoNano,
  esp32DevKit,
];

export const builtinLibrary: FootprintLibrary = createLibrary(BUILTIN_FOOTPRINTS);
