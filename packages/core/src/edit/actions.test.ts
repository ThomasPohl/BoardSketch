import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { builtinLibrary, dip, resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import { holeKey } from '../model/grid';
import {
  addComponent,
  addWire,
  createComponent,
  EMPTY_SELECTION,
  moveItems,
  moveWireEnd,
  nextDesignator,
  pruneSelection,
  refreshComponentPins,
  removeItems,
  rotateItems,
  type Selection,
  selectionPoints,
  setBoard,
  setComponentParams,
  setComponentPart,
  setWireSide,
  toggleCut,
  updateComponentLabels,
} from './actions';

const board = {
  cols: 20,
  rows: 10,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};
const empty = createEmptyDocument(board);
const pos = (col: number, row: number) => ({ col, row });

function withResistor(doc: BoardDocument = empty, id = 'r', at = pos(2, 2)) {
  return addComponent(doc, createComponent(doc, resistorAxial, { id, position: at }));
}

const sel = (s: Partial<Selection>): Selection => ({ ...EMPTY_SELECTION, ...s });

describe('designators', () => {
  it('uses the lowest free number per prefix', () => {
    let doc = empty;
    expect(nextDesignator(doc, 'R')).toBe('R1');
    doc = withResistor(doc, 'a');
    doc = withResistor(doc, 'b');
    expect(doc.components.map((c) => c.designator)).toEqual(['R1', 'R2']);
    doc = removeItems(doc, sel({ components: ['a'] }));
    expect(nextDesignator(doc, 'R')).toBe('R1');
    expect(nextDesignator(doc, 'U')).toBe('U1');
  });

  it('only counts exact prefix matches', () => {
    const doc = addComponent(
      empty,
      createComponent(empty, resistorAxial, { id: 'x', position: pos(0, 0), designator: 'RV1' }),
    );
    expect(nextDesignator(doc, 'R')).toBe('R1');
    expect(nextDesignator(doc, 'RV')).toBe('RV2');
  });
});

describe('components', () => {
  it('creates components with default params and a pin snapshot', () => {
    const c = createComponent(empty, dip, { id: 'u', position: pos(5, 1) });
    expect(c).toMatchObject({ footprint: 'dip', params: { pins: 8, rowSpacing: 3 }, rotation: 0 });
    expect(c.pins).toHaveLength(8);
    expect(c.designator).toBe('U1');
  });

  it('rebuilds pins when params change', () => {
    const doc = setComponentParams(withResistor(), 'r', { pitch: 6 }, builtinLibrary);
    expect(doc.components[0]?.params).toEqual({ pitch: 6, power: 0.25, bands: 4 });
    expect(doc.components[0]?.pins[1]?.offset).toEqual(pos(0, 6));
  });

  it('refreshes outdated pin snapshots', () => {
    const outdated = withResistor();
    const broken: BoardDocument = {
      ...outdated,
      components: outdated.components.map((c) => ({ ...c, pins: c.pins.slice(0, 1) })),
    };
    expect(derive(broken, builtinLibrary).outdatedComponents).toEqual(['r']);
    const fixed = refreshComponentPins(broken, ['r'], builtinLibrary);
    expect(derive(fixed, builtinLibrary).outdatedComponents).toEqual([]);
  });

  it('updates labels and removes empty values', () => {
    let doc = updateComponentLabels(withResistor(), 'r', { value: ' 10k ' });
    expect(doc.components[0]?.value).toBe('10k');
    doc = updateComponentLabels(doc, 'r', { value: '', designator: 'R7' });
    expect(doc.components[0]).not.toHaveProperty('value');
    expect(doc.components[0]?.designator).toBe('R7');
  });

  it('sets and clears the schematic part without touching pins', () => {
    const doc = addComponent(empty, createComponent(empty, dip, { id: 'u', position: pos(2, 2) }));
    const withPart = setComponentPart(doc, 'u', 'ne555');
    expect(withPart.components[0]?.part).toBe('ne555');
    expect(withPart.components[0]?.pins).toBe(doc.components[0]?.pins);
    expect(setComponentPart(withPart, 'u', 'ne555')).toBe(withPart);
    const cleared = setComponentPart(withPart, 'u', ' ');
    expect(cleared.components[0]).not.toHaveProperty('part');
    expect(setComponentPart(cleared, 'u', undefined)).toBe(cleared);
  });

  it('returns the same document for no-ops', () => {
    const doc = withResistor();
    expect(updateComponentLabels(doc, 'r', { designator: 'R1' })).toBe(doc);
    expect(moveItems(doc, sel({ components: ['r'] }), pos(0, 0))).toBe(doc);
    expect(removeItems(doc, EMPTY_SELECTION)).toBe(doc);
    expect(setBoard(doc, board)).toBe(doc);
  });
});

describe('wires and cuts', () => {
  it('ignores zero-length wires', () => {
    expect(addWire(empty, { id: 'w', from: pos(1, 1), to: pos(1, 1), side: 'top' })).toBe(empty);
  });

  it('toggles cuts', () => {
    const once = toggleCut(empty, { id: 'c1', kind: 'hole', at: pos(3, 3) });
    expect(once.cuts).toHaveLength(1);
    const twice = toggleCut(once, { id: 'c2', kind: 'hole', at: pos(3, 3) });
    expect(twice.cuts).toHaveLength(0);
    const both = toggleCut(once, { id: 'c3', kind: 'gap', at: pos(3, 3) });
    expect(both.cuts).toHaveLength(2);
  });

  it('moves wires to the other side', () => {
    const doc = addWire(empty, { id: 'w', from: pos(1, 1), to: pos(1, 3), side: 'top' });
    expect(setWireSide(doc, ['w'], 'bottom').wires[0]?.side).toBe('bottom');
    expect(setWireSide(doc, ['w'], 'top')).toBe(doc);
  });

  it('moves one wire end and keeps the other', () => {
    const doc = addWire(empty, { id: 'w', from: pos(1, 1), to: pos(1, 3), side: 'top' });
    const to = moveWireEnd(doc, 'w', 'to', pos(4, 5));
    expect(to.wires[0]).toMatchObject({ from: pos(1, 1), to: pos(4, 5), side: 'top' });
    const from = moveWireEnd(doc, 'w', 'from', pos(0, 0));
    expect(from.wires[0]).toMatchObject({ from: pos(0, 0), to: pos(1, 3) });
  });

  it('ignores wire end moves that would change nothing or break the wire', () => {
    let doc = addWire(empty, { id: 'w', from: pos(1, 1), to: pos(1, 3), side: 'top' });
    expect(moveWireEnd(doc, 'w', 'to', pos(1, 3))).toBe(doc);
    expect(moveWireEnd(doc, 'w', 'to', pos(1, 1))).toBe(doc);
    expect(moveWireEnd(doc, 'w', 'to', pos(25, 1))).toBe(doc);
    expect(moveWireEnd(doc, 'unknown', 'to', pos(2, 2))).toBe(doc);
    doc = {
      ...doc,
      wires: [{ id: 'b', from: pos(5, 5), to: pos(5, 6), side: 'bottom', blob: true }],
    };
    expect(moveWireEnd(doc, 'b', 'to', pos(5, 8))).toBe(doc);
  });

  it('rejects gaps at the strip end and cuts off the board', () => {
    expect(toggleCut(empty, { id: 'c', kind: 'gap', at: pos(19, 0) })).toBe(empty);
    expect(toggleCut(empty, { id: 'c', kind: 'hole', at: pos(20, 0) })).toBe(empty);
  });
});

describe('selection actions', () => {
  const doc = toggleCut(
    addWire(withResistor(), { id: 'w', from: pos(5, 5), to: pos(5, 7), side: 'top' }),
    { id: 'c', kind: 'hole', at: pos(8, 1) },
  );
  const all = sel({ components: ['r'], wires: ['w'], cuts: ['c'] });

  it('moves everything selected', () => {
    const moved = moveItems(doc, all, pos(1, -1));
    expect(selectionPoints(moved, all)).toEqual(
      selectionPoints(doc, all).map((p) => pos(p.col + 1, p.row - 1)),
    );
  });

  it('removes items and prunes the selection', () => {
    const removed = removeItems(doc, sel({ wires: ['w'] }));
    expect(removed.wires).toHaveLength(0);
    expect(pruneSelection(removed, all)).toEqual(sel({ components: ['r'], cuts: ['c'] }));
  });

  it('rotates a single component in place', () => {
    const rotated = rotateItems(doc, sel({ components: ['r'] }));
    const c = rotated.components[0];
    expect(c?.rotation).toBe(90);
    // resistor pins (2,2)-(2,6) → horizontal around the centre (2,4)
    expect(c && resolvePins(c).map((p) => holeKey(p.pos))).toEqual(['4,4', '0,4']);
  });
});

describe('selection actions – properties', () => {
  const arbDoc = fc
    .record({
      at: fc.record({ col: fc.integer({ min: 0, max: 15 }), row: fc.integer({ min: 0, max: 5 }) }),
      w1: fc.record({ col: fc.integer({ min: 0, max: 19 }), row: fc.integer({ min: 0, max: 9 }) }),
      w2: fc.record({ col: fc.integer({ min: 0, max: 19 }), row: fc.integer({ min: 0, max: 9 }) }),
    })
    .map(({ at, w1, w2 }) =>
      addWire(withResistor(empty, 'r', at), { id: 'w', from: w1, to: w2, side: 'top' }),
    );
  const all = sel({ components: ['r'], wires: ['w'] });
  const shape = (d: BoardDocument) => {
    const pts = selectionPoints(d, all);
    const minC = Math.min(...pts.map((p) => p.col));
    const minR = Math.min(...pts.map((p) => p.row));
    return pts.map((p) => holeKey(pos(p.col - minC, p.row - minR))).sort();
  };

  it('four rotations return to the original layout', () => {
    fc.assert(
      fc.property(arbDoc, (d) => {
        let r = d;
        for (let i = 0; i < 4; i++) {
          r = rotateItems(r, all);
        }
        expect(selectionPoints(r, all)).toEqual(selectionPoints(d, all));
      }),
    );
  });

  it('moving does not change shape or connectivity between selected items', () => {
    fc.assert(
      fc.property(
        arbDoc,
        fc.integer({ min: -3, max: 3 }),
        fc.integer({ min: -3, max: 3 }),
        (d, dc, dr) => {
          const moved = moveItems(d, all, pos(dc, dr));
          expect(shape(moved)).toEqual(shape(d));
        },
      ),
    );
  });
});
