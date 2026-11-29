import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type GridPos,
  holeLabel,
  ROTATIONS,
  type Rotation,
  rotateClockwise,
  rotateOffset,
  rowLabel,
} from './grid';

const arbPos = fc.record({
  col: fc.integer({ min: -100, max: 100 }),
  row: fc.integer({ min: -100, max: 100 }),
});
const arbRotation = fc.constantFrom<Rotation>(...ROTATIONS);

describe('rotateOffset', () => {
  it('rotates clockwise with the y axis pointing down', () => {
    const right: GridPos = { col: 1, row: 0 };
    expect(rotateOffset(right, 90)).toEqual({ col: 0, row: 1 });
    expect(rotateOffset(right, 180)).toEqual({ col: -1, row: 0 });
    expect(rotateOffset(right, 270)).toEqual({ col: 0, row: -1 });
  });

  it('never produces -0', () => {
    const p = rotateOffset({ col: 0, row: 0 }, 180);
    expect(Object.is(p.col, 0) && Object.is(p.row, 0)).toBe(true);
  });

  it('returns to the start after four quarter turns', () => {
    fc.assert(
      fc.property(arbPos, (p) => {
        let q = p;
        for (let i = 0; i < 4; i++) {
          q = rotateOffset(q, 90);
        }
        expect(q).toEqual(p);
      }),
    );
  });

  it('composes: rotating by a then b equals rotating by a + b', () => {
    fc.assert(
      fc.property(arbPos, arbRotation, arbRotation, (p, a, b) => {
        const combined = ((a + b) % 360) as Rotation;
        expect(rotateOffset(rotateOffset(p, a), b)).toEqual(rotateOffset(p, combined));
      }),
    );
  });

  it('preserves the distance to the anchor', () => {
    fc.assert(
      fc.property(arbPos, arbRotation, (p, r) => {
        const q = rotateOffset(p, r);
        expect(q.col ** 2 + q.row ** 2).toBe(p.col ** 2 + p.row ** 2);
      }),
    );
  });
});

describe('rotateClockwise', () => {
  it('cycles through all rotations', () => {
    expect(rotateClockwise(0)).toBe(90);
    expect(rotateClockwise(270)).toBe(0);
  });
});

describe('labels', () => {
  it('labels rows like Veroboard', () => {
    expect(rowLabel(0)).toBe('A');
    expect(rowLabel(25)).toBe('Z');
    expect(rowLabel(26)).toBe('AA');
    expect(rowLabel(27)).toBe('AB');
    expect(rowLabel(701)).toBe('ZZ');
    expect(rowLabel(702)).toBe('AAA');
  });

  it('combines row letter and 1-based column', () => {
    expect(holeLabel({ col: 6, row: 2 })).toBe('C7');
  });
});
