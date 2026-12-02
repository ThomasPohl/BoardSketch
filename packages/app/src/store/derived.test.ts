import {
  addComponent,
  createComponent,
  createEmptyDocument,
  resistorAxial,
  toggleCut,
} from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { derivedOf, layoutHintsOf, netlistOf, referenceCheckOf, schematicOf } from './derived';

const board = {
  cols: 10,
  rows: 10,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};

function sample() {
  const empty = createEmptyDocument(board);
  return addComponent(
    empty,
    createComponent(empty, resistorAxial, { id: 'r1', position: { col: 1, row: 1 } }),
  );
}

describe('derived data cache', () => {
  it('computes data once per document version', () => {
    const doc = sample();
    expect(derivedOf(doc)).toBe(derivedOf(doc));
    expect(netlistOf(doc)).toBe(netlistOf(doc));
    expect(layoutHintsOf(doc)).toBe(layoutHintsOf(doc));
    expect(schematicOf(doc, 3)).toBe(schematicOf(doc, 3));
  });

  it('recomputes for a new document version', () => {
    const doc = sample();
    const next = toggleCut(doc, { id: 'c1', kind: 'gap', at: { col: 2, row: 1 } });
    expect(derivedOf(next)).not.toBe(derivedOf(doc));
    expect(derivedOf(next).nets).not.toEqual(derivedOf(doc).nets);
  });

  it('recomputes the schematic when the label setting changes', () => {
    const doc = sample();
    const three = schematicOf(doc, 3);
    expect(schematicOf(doc, 4)).not.toBe(three);
  });

  it('has no reference check without a reference netlist', () => {
    expect(referenceCheckOf(sample())).toBeNull();
  });
});
