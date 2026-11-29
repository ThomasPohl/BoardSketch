import type { BandColor } from '../model/footprint';

/*
 * Resistor values and colour codes (IEC 60062).
 *
 * Pure functions without texts: colour names are ids that the app translates
 * (`resistor.color.<id>`) and maps to CSS classes (`color-<id>`).
 */

/** Digit colours, index = digit. */
export const DIGIT_COLORS: readonly BandColor[] = [
  'black',
  'brown',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'violet',
  'grey',
  'white',
];

/** Multiplier colour for a power of ten from -2 (silver) to 9 (white). */
function multiplierColor(exponent: number): BandColor | undefined {
  if (exponent === -2) {
    return 'silver';
  }
  if (exponent === -1) {
    return 'gold';
  }
  return DIGIT_COLORS[exponent];
}

const PREFIX: Readonly<Record<string, number>> = {
  r: 1,
  R: 1,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
};

/** Rounds away binary noise such as 4.7 * 1000 = 4700.000000000001. */
const clean = (n: number) => Number(n.toPrecision(12));

/**
 * Parses a resistance as written on schematics and parts lists.
 *
 * Accepts `220`, `220R`, `4k7`, `4.7k`, `4,7 kΩ`, `0R1`, `R47`, `1M5`,
 * `100m` (milli, as in SI), `10 Ohm`. Returns ohms, or `null` if the text is
 * not a plain resistance (e.g. `10k 1%`, `NTC`).
 */
export function parseResistance(text: string): number | null {
  const s = text
    .trim()
    .replace(/\s+/g, '')
    .replace(/(Ω|ohms?)$/i, '')
    .replace(',', '.');
  if (s === '') {
    return null;
  }
  // Prefix as decimal point: 4k7, 0R1, 1M5, 220R, 10k
  const infix = /^(\d+)([rRmkKMG])(\d*)$/.exec(s);
  if (infix) {
    const [, int = '', p = '', frac = ''] = infix;
    return clean(Number(`${int}.${frac || '0'}`) * (PREFIX[p] ?? 1));
  }
  // Leading R: R47 = 0.47 Ω
  const leadingR = /^[rR](\d+)$/.exec(s);
  if (leadingR) {
    return Number(`0.${leadingR[1]}`);
  }
  // Decimal number with optional prefix: 4.7k, 220, 1.5M
  const decimal = /^(\d+(?:\.\d+)?|\.\d+)([mkKMG])?$/.exec(s);
  if (decimal) {
    const [, num = '', p] = decimal;
    return clean(Number(num) * (p ? (PREFIX[p] ?? 1) : 1));
  }
  return null;
}

export type BandCount = 4 | 5;

export interface ColorCode {
  /** Digit bands followed by the multiplier band. */
  readonly value: readonly BandColor[];
  /** Tolerance band: gold (5 %) for 4 bands, brown (1 %) for 5 bands. */
  readonly tolerance: BandColor;
}

/**
 * Colour bands for a resistance, or `null` if it cannot be shown exactly
 * with the given number of bands (too many significant digits, below
 * 0.1 Ω or above the white multiplier). Zero-ohm links get one black band.
 */
export function colorCode(ohms: number, bands: BandCount): ColorCode | null {
  if (!Number.isFinite(ohms) || ohms < 0) {
    return null;
  }
  if (ohms === 0) {
    return { value: ['black'], tolerance: 'black' };
  }
  const digits = bands - 2;
  for (let exp = -2; exp <= 9; exp++) {
    const significand = clean(ohms / 10 ** exp);
    if (significand >= 10 ** (digits - 1) && significand < 10 ** digits) {
      if (!Number.isInteger(significand)) {
        return null;
      }
      const color = multiplierColor(exp);
      if (!color) {
        return null;
      }
      const digitColors = String(significand)
        .split('')
        .map((d) => DIGIT_COLORS[Number(d)] ?? 'black');
      return { value: [...digitColors, color], tolerance: bands === 4 ? 'gold' : 'brown' };
    }
  }
  return null;
}

/** Colour code for the value text of a resistor, or `null`. */
export function colorCodeOf(value: string | undefined, bands: BandCount): ColorCode | null {
  const ohms = value === undefined ? null : parseResistance(value);
  return ohms === null ? null : colorCode(ohms, bands);
}
