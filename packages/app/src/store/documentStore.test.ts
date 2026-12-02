import {
  addComponent,
  createComponent,
  createEmptyDocument,
  moveItems,
  removeItems,
  resistorAxial,
  toggleCut,
} from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { createDocumentStore } from './documentStore';

const board = {
  cols: 10,
  rows: 10,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};
const pos = (col: number, row: number) => ({ col, row });

function setup() {
  const store = createDocumentStore(createEmptyDocument(board));
  const s = () => store.getState();
  const addResistor = (id: string) =>
    s().apply((doc) =>
      addComponent(doc, createComponent(doc, resistorAxial, { id, position: pos(1, 1) })),
    );
  return { store, s, addResistor };
}

describe('document store', () => {
  it('applies updates as undoable steps', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    addResistor('b');
    expect(s().history.present.components.map((c) => c.designator)).toEqual(['R1', 'R2']);
    s().undo();
    expect(s().history.present.components).toHaveLength(1);
    s().redo();
    expect(s().history.present.components).toHaveLength(2);
  });

  it('does not record no-op updates', () => {
    const { s } = setup();
    const before = s().history;
    s().apply((doc) => doc);
    expect(s().history).toBe(before);
  });

  it('turns a gesture into a single undo step', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    s().select({ components: ['a'], wires: [], cuts: [] });
    s().beginGesture();
    for (let i = 1; i <= 5; i++) {
      s().updateGesture((doc) => moveItems(doc, s().selection, pos(i, 0)));
    }
    s().endGesture();
    expect(s().history.present.components[0]?.position).toEqual(pos(6, 1));
    s().undo();
    expect(s().history.present.components[0]?.position).toEqual(pos(1, 1));
  });

  it('adds no history entry for a gesture without changes', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    const before = s().history;
    s().beginGesture();
    s().updateGesture((doc) => doc);
    s().endGesture();
    expect(s().history).toBe(before);
  });

  it('restores the document when a gesture is cancelled', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    s().beginGesture();
    s().updateGesture((doc) =>
      moveItems(doc, { components: ['a'], wires: [], cuts: [] }, pos(3, 3)),
    );
    s().cancelGesture();
    expect(s().history.present.components[0]?.position).toEqual(pos(1, 1));
    expect(s().history.future).toHaveLength(0);
  });

  it('prunes the selection when items disappear', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    s().apply((doc) => toggleCut(doc, { id: 'c', kind: 'hole', at: pos(5, 5) }));
    s().select({ components: ['a', 'ghost'], wires: [], cuts: ['c'] });
    expect(s().selection).toEqual({ components: ['a'], wires: [], cuts: ['c'] });
    s().apply((doc) => removeItems(doc, s().selection));
    expect(s().selection).toEqual({ components: [], wires: [], cuts: [] });
    s().undo();
    // undo brings the items back, the selection stays empty
    expect(s().history.present.components).toHaveLength(1);
  });

  it('resets document and history', () => {
    const { s, addResistor } = setup();
    addResistor('a');
    s().reset(createEmptyDocument({ ...board, cols: 5 }));
    expect(s().history.past).toHaveLength(0);
    expect(s().history.present.board.cols).toBe(5);
  });
});
