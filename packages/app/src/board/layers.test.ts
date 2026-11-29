import { builtinLibrary, type ComponentInstance, type Rotation } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { pinNumberPositions, showsPinNumbers } from './layers';

const place = (
  footprint: string,
  params: Record<string, number>,
  rotation: Rotation,
  col: number,
  row: number,
): ComponentInstance => {
  const def = builtinLibrary.get(footprint);
  if (!def) {
    throw new Error(`${footprint} footprint missing`);
  }
  return {
    id: footprint,
    footprint,
    params,
    pins: def.build(params).pins,
    position: { col, row },
    rotation,
    designator: 'X1',
  };
};

const dip8 = (rotation: Rotation, col: number, row: number) =>
  place('dip', { pins: 8, rowSpacing: 3 }, rotation, col, row);

/** "pin@col,row" for compact comparison. */
const compact = (c: ComponentInstance) =>
  pinNumberPositions(c).map(({ pinId, pos }) => `${pinId}@${pos.col},${pos.row}`);

describe('pin numbers', () => {
  it('sit inside the DIP body next to their pads', () => {
    expect(compact(dip8(0, 9, 1))).toEqual([
      '1@9.6,1',
      '2@9.6,2',
      '3@9.6,3',
      '4@9.6,4',
      '5@11.4,4',
      '6@11.4,3',
      '7@11.4,2',
      '8@11.4,1',
    ]);
  });

  it('follow the rotation of the pins', () => {
    // Same holes as above, but turned by 180°: pin 1 is bottom right.
    expect(compact(dip8(180, 12, 4))).toEqual([
      '1@11.4,4',
      '2@11.4,3',
      '3@11.4,2',
      '4@11.4,1',
      '5@9.6,1',
      '6@9.6,2',
      '7@9.6,3',
      '8@9.6,4',
    ]);
  });

  it('move vertically when the pin columns become rows', () => {
    const at = new Map(pinNumberPositions(dip8(90, 5, 2)).map((p) => [p.pinId, p.pos]));
    expect(at.get('1')).toEqual({ col: 5, row: 2.6 });
    expect(at.get('8')).toEqual({ col: 5, row: 4.4 });
  });

  it('sit left of a single row of legs (TO-220, TO-92)', () => {
    expect(compact(place('to220', {}, 0, 2, 1))).toEqual(['1@1.15,1', '2@1.15,2', '3@1.15,3']);
    // Turned by 180° (pin 1 at the bottom), the numbers move to the right.
    expect(compact(place('to220', {}, 180, 0, 4))).toEqual(['1@0.85,4', '2@0.85,3', '3@0.85,2']);
  });

  it('are shown for ICs and three-legged semiconductors only', () => {
    expect(showsPinNumbers(dip8(0, 0, 0))).toBe(true);
    expect(showsPinNumbers(place('to220', {}, 0, 0, 0))).toBe(true);
    expect(showsPinNumbers(place('to92', {}, 0, 0, 0))).toBe(true);
    expect(showsPinNumbers(place('diode-axial', {}, 0, 0, 0))).toBe(false);
    expect(showsPinNumbers(place('resistor-axial', {}, 0, 0, 0))).toBe(false);
    expect(showsPinNumbers(place('trimmer', {}, 0, 0, 0))).toBe(false);
  });
});
