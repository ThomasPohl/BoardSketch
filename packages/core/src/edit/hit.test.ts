import { describe, expect, it } from 'vitest';
import { resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import { addComponent, addWire, createComponent, EMPTY_SELECTION, toggleCut } from './actions';
import {
  cutTarget,
  hitTest,
  isSelected,
  itemsInRect,
  mergeSelections,
  selectAll,
  snap,
  toggleInSelection,
  wireEndAt,
} from './hit';

const board = {
  cols: 10,
  rows: 10,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};
const pos = (col: number, row: number) => ({ col, row });

// Resistor from (2,1) to (2,5), top wire (5,1)–(5,6), bottom wire (7,1)–(7,3),
// drilled hole at (8,8), gap between (0,8) and (1,8).
let doc: BoardDocument = createEmptyDocument(board);
doc = addComponent(doc, createComponent(doc, resistorAxial, { id: 'r', position: pos(2, 1) }));
doc = addWire(doc, { id: 'top', from: pos(5, 1), to: pos(5, 6), side: 'top' });
doc = addWire(doc, { id: 'bottom', from: pos(7, 1), to: pos(7, 3), side: 'bottom' });
doc = toggleCut(doc, { id: 'hole', kind: 'hole', at: pos(8, 8) });
doc = toggleCut(doc, { id: 'gap', kind: 'gap', at: pos(0, 8) });

describe('hitTest', () => {
  it('finds components inside their pin box', () => {
    expect(hitTest(doc, { x: 2.3, y: 3 })).toEqual({ kind: 'component', id: 'r' });
    expect(hitTest(doc, { x: 3, y: 3 })).toBeNull();
  });

  it('finds wires near their line', () => {
    expect(hitTest(doc, { x: 5.1, y: 3.5 })).toEqual({ kind: 'wire', id: 'top' });
    expect(hitTest(doc, { x: 7, y: 2 })).toEqual({ kind: 'wire', id: 'bottom' });
    expect(hitTest(doc, { x: 5, y: 7 })).toBeNull();
  });

  it('finds cuts', () => {
    expect(hitTest(doc, { x: 8.1, y: 8 })).toEqual({ kind: 'cut', id: 'hole' });
    expect(hitTest(doc, { x: 0.5, y: 8 })).toEqual({ kind: 'cut', id: 'gap' });
  });

  it('prefers top wires over components over bottom wires', () => {
    const stacked = addWire(doc, { id: 'over', from: pos(1, 3), to: pos(3, 3), side: 'top' });
    expect(hitTest(stacked, { x: 2, y: 3 })).toEqual({ kind: 'wire', id: 'over' });
  });
});

describe('wireEndAt', () => {
  it('finds the end of a wire near its hole', () => {
    expect(wireEndAt(doc, 'top', { x: 5.1, y: 1.1 })).toBe('from');
    expect(wireEndAt(doc, 'top', { x: 5, y: 6.2 })).toBe('to');
    expect(wireEndAt(doc, 'top', { x: 5, y: 3.5 })).toBeNull();
    expect(wireEndAt(doc, 'unknown', { x: 5, y: 1 })).toBeNull();
  });

  it('picks the nearer end on a short wire', () => {
    const short = addWire(doc, { id: 's', from: pos(0, 0), to: pos(1, 0), side: 'top' });
    expect(wireEndAt(short, 's', { x: 0.25, y: 0 })).toBe('from');
    expect(wireEndAt(short, 's', { x: 0.75, y: 0 })).toBe('to');
    expect(wireEndAt(short, 's', { x: 0.5, y: 0 })).toBeNull();
  });

  it('ignores solder blobs', () => {
    const withBlob: BoardDocument = {
      ...doc,
      wires: [{ id: 'b', from: pos(0, 0), to: pos(0, 1), side: 'bottom', blob: true }],
    };
    expect(wireEndAt(withBlob, 'b', { x: 0, y: 0 })).toBeNull();
  });
});

describe('selection helpers', () => {
  it('selects items completely inside a rectangle', () => {
    const s = itemsInRect(doc, { minX: 1, minY: 0, maxX: 6, maxY: 6 });
    expect(s).toEqual({ components: ['r'], wires: ['top'], cuts: [] });
    expect(itemsInRect(doc, { minX: 1, minY: 0, maxX: 6, maxY: 4 }).components).toEqual([]);
  });

  it('toggles and merges', () => {
    const item = { kind: 'wire', id: 'top' } as const;
    const s = toggleInSelection(EMPTY_SELECTION, item);
    expect(isSelected(s, item)).toBe(true);
    expect(isSelected(toggleInSelection(s, item), item)).toBe(false);
    expect(mergeSelections(s, selectAll(doc))).toEqual(selectAll(doc));
  });

  it('snaps to the nearest hole', () => {
    expect(snap({ x: 2.4, y: -0.2 })).toEqual(pos(2, 0));
  });
});

describe('cutTarget', () => {
  it('drills near a hole and cuts between holes', () => {
    expect(cutTarget(board, { x: 3.1, y: 2.2 })).toEqual({ kind: 'hole', at: pos(3, 2) });
    expect(cutTarget(board, { x: 3.5, y: 2.2 })).toEqual({ kind: 'gap', at: pos(3, 2) });
  });

  it('follows the strip direction', () => {
    const v = { ...board, type: 'stripboard' as const, stripDirection: 'vertical' as const };
    expect(cutTarget(v, { x: 3.1, y: 2.5 })).toEqual({ kind: 'gap', at: pos(3, 2) });
    expect(cutTarget(v, { x: 3.5, y: 2 })).toEqual({ kind: 'hole', at: pos(4, 2) });
  });

  it('returns null off the board and at the strip end', () => {
    expect(cutTarget(board, { x: -2, y: 1 })).toBeNull();
    expect(cutTarget(board, { x: 9.5, y: 1 })).toBeNull();
  });
});
