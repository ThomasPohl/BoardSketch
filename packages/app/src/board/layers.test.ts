import { builtinLibrary, type ComponentInstance, type Rotation } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { pinLabels, showsPinNumbers } from './layers';

const place = (
  footprint: string,
  params: Record<string, number>,
  rotation: Rotation,
  col: number,
  row: number,
  value?: string,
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
    ...(value ? { value } : {}),
  };
};

const dip8 = (rotation: Rotation, col: number, row: number) =>
  place('dip', { pins: 8, rowSpacing: 3 }, rotation, col, row);

/** "text@col,row" (plus ">" for start, "<" for end alignment) for compact comparison. */
const compact = (c: ComponentInstance) =>
  pinLabels(c).map(({ text, pos, anchor }) => {
    const align = anchor === 'start' ? '>' : anchor === 'end' ? '<' : '';
    return `${text}@${pos.col},${pos.row}${align}`;
  });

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
    const at = new Map(pinLabels(dip8(90, 5, 2)).map((p) => [p.pinId, p.pos]));
    expect(at.get('1')).toEqual({ col: 5, row: 2.6 });
    expect(at.get('8')).toEqual({ col: 5, row: 4.4 });
  });

  it('sit left of a single row of legs (TO-220, TO-92)', () => {
    expect(compact(place('to220', {}, 0, 2, 1))).toEqual(['1@1.25,1<', '2@1.25,2<', '3@1.25,3<']);
    // Turned by 180° (pin 1 at the bottom), the labels move to the right.
    expect(compact(place('to220', {}, 180, 0, 4))).toEqual(['1@0.75,4>', '2@0.75,3>', '3@0.75,2>']);
    // Turned by 90°, the row runs left; labels sit above the pads.
    expect(compact(place('to92', {}, 90, 3, 3))).toEqual(['1@3,2.4', '2@2,2.4', '3@1,2.4']);
  });

  it('show the pin names of a recognised transistor or regulator', () => {
    expect(compact(place('to220', {}, 0, 2, 1, 'IRLZ44N'))).toEqual([
      'G@1.25,1<',
      'D@1.25,2<',
      'S@1.25,3<',
    ]);
    const texts = (c: ComponentInstance) => pinLabels(c).map((l) => l.text);
    expect(texts(place('to92', {}, 0, 2, 1, 'BC547B'))).toEqual(['C', 'B', 'E']);
    expect(texts(place('to220', {}, 0, 2, 1, 'LM7805'))).toEqual(['IN', 'GND', 'OUT']);
    // DIPs keep their numbers: names like "OUT1" do not fit into the body.
    expect(texts(dip8(0, 0, 0))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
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
