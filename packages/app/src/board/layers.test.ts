import { builtinLibrary, type ComponentInstance, type Rotation } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { pinNumberPositions } from './layers';

const dip8 = (rotation: Rotation, col: number, row: number): ComponentInstance => {
  const def = builtinLibrary.get('dip');
  if (!def) {
    throw new Error('dip footprint missing');
  }
  const params = { pins: 8, rowSpacing: 3 };
  return {
    id: 'u1',
    footprint: 'dip',
    params,
    pins: def.build(params).pins,
    position: { col, row },
    rotation,
    designator: 'U1',
  };
};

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
});
