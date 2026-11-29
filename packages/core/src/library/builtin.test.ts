import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  defaultParams,
  type FootprintDef,
  type ParamValues,
  type PinDef,
} from '../model/footprint';
import { BUILTIN_FOOTPRINTS, builtinLibrary, resistorAxial, resistorGeometry } from './builtin';

/** Compact, reviewable pin list: "id@col,row ..." */
const pinString = (pins: readonly PinDef[]) =>
  pins.map((p) => `${p.id}@${p.offset.col},${p.offset.row}`).join(' ');

const pinsOf = (id: string, params: ParamValues = {}) => {
  const def = builtinLibrary.get(id);
  if (!def) {
    throw new Error(`unknown footprint ${id}`);
  }
  return pinString(def.build(defaultParams(def, params)).pins);
};

/*
 * Pin snapshots. These protect saved files: if one of these changes, the
 * footprint needs a new id instead (see builtin.ts).
 */
describe('built-in footprint pins', () => {
  it.each([
    ['resistor-axial', {}, '1@0,0 2@0,4'],
    ['resistor-axial', { pitch: 6 }, '1@0,0 2@0,6'],
    ['resistor-axial', { pitch: 1 }, '1@0,0 2@0,1'],
    ['resistor-axial', { pitch: 4, power: 2, bands: 5 }, '1@0,0 2@0,4'],
    ['diode-axial', {}, 'A@0,0 K@0,4'],
    ['capacitor-ceramic', {}, '1@0,0 2@0,2'],
    ['capacitor-electrolytic', {}, '+@0,0 -@0,2'],
    ['capacitor-electrolytic', { pitch: 3, diameter: 10 }, '+@0,0 -@0,3'],
    ['led', {}, 'A@0,0 K@0,1'],
    ['to92', {}, '1@0,0 2@0,1 3@0,2'],
    ['dip', {}, '1@0,0 2@0,1 3@0,2 4@0,3 5@3,3 6@3,2 7@3,1 8@3,0'],
    ['dip', { pins: 4, rowSpacing: 6 }, '1@0,0 2@0,1 3@6,1 4@6,0'],
    ['pin-header', {}, '1@0,0 2@0,1 3@0,2 4@0,3'],
    ['pin-header', { pins: 1 }, '1@0,0'],
    ['terminal-block', {}, '1@0,0 2@0,2'],
    ['terminal-block', { pins: 3 }, '1@0,0 2@0,2 3@0,4'],
    ['trimmer', {}, '1@0,0 2@0,1 3@0,2'],
    ['to220', {}, '1@0,0 2@0,1 3@0,2'],
    ['ntc', {}, '1@0,0 2@0,2'],
    ['ntc', { pitch: 1 }, '1@0,0 2@0,1'],
    ['potentiometer', {}, '1@0,0 2@0,2 3@0,4'],
    ['inductor-axial', {}, '1@0,0 2@0,4'],
    ['crystal-hc49', {}, '1@0,0 2@0,2'],
    ['to126', {}, '1@0,0 2@0,1 3@0,2'],
    ['push-button', {}, '1@0,0 2@3,0 3@0,2 4@3,2'],
    ['inductor-radial', {}, '1@0,0 2@0,2'],
  ] as const)('%s %o', (id, params, expected) => {
    expect(pinsOf(id, params)).toBe(expected);
  });

  it.each([
    ['arduino-nano', {}, 6],
    ['esp32-devkit', {}, 10],
    ['esp32-devkit', { rowSpacing: 9 }, 9],
  ] as const)('%s %o: two rows of 15, numbered like a DIP', (id, params, spacing) => {
    const pins = pinsOf(id, params).split(' ');
    expect(pins).toHaveLength(30);
    expect([pins[0], pins[14], pins[15], pins[29]]).toEqual([
      '1@0,0',
      '15@0,14',
      `16@${spacing},14`,
      `30@${spacing},0`,
    ]);
  });

  it('covers every built-in footprint', () => {
    expect(BUILTIN_FOOTPRINTS.map((f) => f.id).sort()).toEqual([
      'arduino-nano',
      'capacitor-ceramic',
      'capacitor-electrolytic',
      'crystal-hc49',
      'diode-axial',
      'dip',
      'esp32-devkit',
      'inductor-axial',
      'inductor-radial',
      'led',
      'ntc',
      'pin-header',
      'potentiometer',
      'push-button',
      'resistor-axial',
      'terminal-block',
      'to126',
      'to220',
      'to92',
      'trimmer',
    ]);
  });
});

describe('parameter handling', () => {
  it('clamps out-of-range and replaces invalid values', () => {
    expect(pinsOf('resistor-axial', { pitch: 99 })).toBe('1@0,0 2@0,12');
    expect(pinsOf('resistor-axial', { pitch: 0 })).toBe('1@0,0 2@0,1');
    expect(pinsOf('diode-axial', { pitch: 1 })).toBe('A@0,0 K@0,3');
    expect(pinsOf('resistor-axial', { pitch: 'x' })).toBe('1@0,0 2@0,4');
    expect(pinsOf('dip', { pins: 7 })).toBe(pinsOf('dip'));
  });
});

// --- Properties -----------------------------------------------------------

/** Random parameter values, including invalid ones. */
const arbParams = (def: FootprintDef) =>
  fc.record(
    Object.fromEntries(
      def.params.map((p) => [
        p.key,
        fc.oneof(
          fc.constantFrom(...(p.options ?? [p.default])),
          fc.integer({ min: (p.min ?? 0) - 5, max: (p.max ?? 10) + 5 }),
        ),
      ]),
    ),
  );

const arbFootprintWithParams = fc
  .constantFrom(...BUILTIN_FOOTPRINTS)
  .chain((def) => fc.record({ def: fc.constant(def), params: arbParams(def) }));

describe('built-in footprint invariants', () => {
  it('has pin 1 at the anchor, unique pin ids and positions on the grid', () => {
    fc.assert(
      fc.property(arbFootprintWithParams, ({ def, params }) => {
        const { pins, body } = def.build(params);
        expect(pins.length).toBeGreaterThan(0);
        expect(pins[0]?.offset).toEqual({ col: 0, row: 0 });
        expect(new Set(pins.map((p) => p.id)).size).toBe(pins.length);
        const positions = pins.map((p) => `${p.offset.col},${p.offset.row}`);
        expect(new Set(positions).size).toBe(pins.length);
        for (const p of pins) {
          expect(Number.isInteger(p.offset.col) && Number.isInteger(p.offset.row)).toBe(true);
        }
        for (const shape of body) {
          for (const v of Object.values(shape)) {
            if (typeof v === 'number') {
              expect(Number.isFinite(v)).toBe(true);
            }
          }
        }
      }),
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(arbFootprintWithParams, ({ def, params }) => {
        expect(def.build(params)).toEqual(def.build(params));
      }),
    );
  });

  it('has unique ids and a designator prefix', () => {
    for (const def of BUILTIN_FOOTPRINTS) {
      expect(def.designatorPrefix).toMatch(/^[A-Z]+$/);
      const validDefaults = def.params.every(
        (p) => p.options === undefined || p.options.includes(p.default),
      );
      expect(validDefaults).toBe(true);
    }
  });
});

describe('axial resistor', () => {
  const geometry = (params: ParamValues) => resistorGeometry(params);

  it('stands at pitch 1–2 and lies from 3', () => {
    expect(geometry({ pitch: 1 }).mount).toBe('standing');
    expect(geometry({ pitch: 2 }).mount).toBe('standing');
    expect(geometry({ pitch: 3 }).mount).toBe('lying');
  });

  it('knows when the body does not fit the pitch', () => {
    expect(geometry({ pitch: 3, power: 0.25 }).fits).toBe(true);
    expect(geometry({ pitch: 4, power: 0.5 }).fits).toBe(false);
    expect(geometry({ pitch: 4, power: 0.5 }).minLyingPitch).toBe(5);
    expect(geometry({ pitch: 1, power: 1 }).fits).toBe(false);
    expect(geometry({ pitch: 2, power: 1 }).fits).toBe(true);
  });

  it('draws colour bands for the value, inside the body', () => {
    const params = defaultParams(resistorAxial);
    const marks = resistorAxial.valueMarks?.(params, '4k7') ?? [];
    expect(marks.map((m) => ('color' in m ? m.color : undefined))).toEqual([
      'yellow',
      'violet',
      'red',
      'gold',
    ]);
    const body = resistorAxial.build(params).body.find((s) => s.kind === 'rect');
    for (const m of marks) {
      if (m.kind !== 'rect' || body?.kind !== 'rect') {
        throw new Error('expected rects');
      }
      expect(m.y).toBeGreaterThanOrEqual(body.y);
      expect(m.y + m.h).toBeLessThanOrEqual(body.y + body.h);
    }
  });

  it('draws no bands for unknown values or standing resistors', () => {
    const params = defaultParams(resistorAxial);
    expect(resistorAxial.valueMarks?.(params, 'NTC')).toEqual([]);
    expect(resistorAxial.valueMarks?.(params, undefined)).toEqual([]);
    expect(resistorAxial.valueMarks?.({ ...params, pitch: 1 }, '4k7')).toEqual([]);
  });

  it('colours the body by band count: beige for 4, light blue for 5', () => {
    const color = (bands: number) =>
      resistorAxial
        .build({ bands })
        .body.flatMap((s) => (s.kind === 'rect' && s.color ? [s.color] : []));
    expect(color(4)).toEqual(['beige']);
    expect(color(5)).toEqual(['lightblue']);
  });
});
