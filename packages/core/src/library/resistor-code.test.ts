import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BandColor } from '../model/footprint';
import { colorCode, colorCodeOf, DIGIT_COLORS, parseResistance } from './resistor-code';

describe('parseResistance', () => {
  it.each([
    ['220', 220],
    ['220R', 220],
    ['4k7', 4700],
    ['4.7k', 4700],
    ['4,7 kΩ', 4700],
    ['10 Ohm', 10],
    ['10kohms', 10_000],
    ['0R1', 0.1],
    ['R47', 0.47],
    ['1M5', 1_500_000],
    ['2G2', 2.2e9],
    ['100m', 0.1],
    ['.5', 0.5],
    ['0', 0],
    ['0R', 0],
  ])('%s → %d', (text, ohms) => {
    expect(parseResistance(text)).toBe(ohms);
  });

  it.each(['', 'NTC', '10k 1%', '4k7k', 'k7', '1.2.3', '-10'])('rejects %j', (text) => {
    expect(parseResistance(text)).toBeNull();
  });
});

describe('colorCode', () => {
  const bands = (ohms: number, n: 4 | 5) => {
    const code = colorCode(ohms, n);
    return code ? [...code.value, code.tolerance].join(' ') : null;
  };

  it.each([
    [4700, 4, 'yellow violet red gold'],
    [220, 4, 'red red brown gold'],
    [10, 4, 'brown black black gold'],
    [1, 4, 'brown black gold gold'],
    [0.47, 4, 'yellow violet silver gold'],
    [1_500_000, 4, 'brown green green gold'],
    [4750, 5, 'yellow violet green brown brown'],
    [100, 5, 'brown black black black brown'],
    [1, 5, 'brown black black silver brown'],
  ] as const)('%d Ω, %d bands → %s', (ohms, n, expected) => {
    expect(bands(ohms, n)).toBe(expected);
  });

  it('gives zero-ohm links one black band', () => {
    expect(colorCode(0, 4)?.value).toEqual(['black']);
  });

  it('refuses values it cannot show exactly', () => {
    expect(colorCode(4750, 4)).toBeNull(); // three significant digits
    expect(colorCode(0.05, 4)).toBeNull(); // below silver
    expect(colorCode(0.1, 5)).toBeNull();
    expect(colorCode(-1, 4)).toBeNull();
    expect(colorCode(Number.NaN, 4)).toBeNull();
  });

  it('reads back the value it encodes', () => {
    const digit = (c: string) => DIGIT_COLORS.indexOf(c as BandColor);
    const multiplier = (c: string) =>
      c === 'silver' ? 0.01 : c === 'gold' ? 0.1 : 10 ** digit(c);
    fc.assert(
      fc.property(
        fc.integer({ min: 10, max: 99 }),
        fc.integer({ min: -2, max: 9 }),
        (sig, exp) => {
          const ohms = Number((sig * 10 ** exp).toPrecision(12));
          const code = colorCode(ohms, 4);
          expect(code).not.toBeNull();
          const [a = '', b = '', m = ''] = code?.value ?? [];
          const decoded = (digit(a) * 10 + digit(b)) * multiplier(m);
          expect(decoded).toBeCloseTo(ohms, 6);
        },
      ),
    );
  });

  it('works on value texts', () => {
    expect(colorCodeOf('4k7', 4)?.value).toEqual(['yellow', 'violet', 'red']);
    expect(colorCodeOf(undefined, 4)).toBeNull();
    expect(colorCodeOf('LDR', 4)).toBeNull();
  });
});
