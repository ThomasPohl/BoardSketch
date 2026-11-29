import {
  type BodyShape,
  createLibrary,
  type FootprintDef,
  type FootprintLibrary,
  numParam,
  type ParamDef,
  type PinDef,
} from '../model/footprint';
import { GRID_PITCH_MM } from '../model/grid';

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
const headerPins: ParamDef = { key: 'pins', type: 'int', default: 4, min: 1, max: 40 };
const terminalPins: ParamDef = { key: 'pins', type: 'int', default: 2, min: 2, max: 12 };

// --- Footprints -----------------------------------------------------------

export const resistorAxial: FootprintDef = {
  id: 'resistor-axial',
  category: 'passive',
  designatorPrefix: 'R',
  params: [axialPitch],
  build(params) {
    const p = numParam(axialPitch, params);
    return { pins: [pin('1', 0, 0), pin('2', 0, p)], body: axialBody(p, 2.6, 0.9) };
  },
};

export const diodeAxial: FootprintDef = {
  id: 'diode-axial',
  category: 'semiconductor',
  designatorPrefix: 'D',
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
        { kind: 'rect', x: -0.55, y: -0.45, w: 1.0, h: 2.9, r: 0.45 },
        // flat side
        { kind: 'line', x1: -0.55, y1: 0, x2: -0.55, y2: 2 },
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

/**
 * NTC thermistor (e.g. 10 k B3950), radial disc or epoxy bead. Pin ids are
 * plain numbers because an NTC has no polarity.
 */
export const ntc: FootprintDef = {
  id: 'ntc',
  category: 'passive',
  designatorPrefix: 'RT',
  params: [radialPitch],
  build(params) {
    const p = numParam(radialPitch, params);
    const r = Math.max(0.6, p / 2 + 0.1);
    return {
      pins: [pin('1', 0, 0), pin('2', 0, p)],
      body: [
        { kind: 'circle', cx: 0, cy: p / 2, r },
        { kind: 'text', x: 0, y: p / 2, text: 'ϑ' },
      ],
    };
  },
};

export const dip: FootprintDef = {
  id: 'dip',
  category: 'ic',
  designatorPrefix: 'U',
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

/** All built-in footprints, in the order shown in the part picker. */
export const BUILTIN_FOOTPRINTS: readonly FootprintDef[] = [
  resistorAxial,
  capacitorCeramic,
  capacitorElectrolytic,
  trimmer,
  ntc,
  diodeAxial,
  led,
  to92,
  to220,
  dip,
  pinHeader,
  terminalBlock,
];

export const builtinLibrary: FootprintLibrary = createLibrary(BUILTIN_FOOTPRINTS);
