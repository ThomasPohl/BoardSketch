import { describe, expect, it } from 'vitest';
import { addComponent, createComponent } from '../edit/actions';
import { capacitorElectrolytic, dip, pinHeader, resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import type { GridPos } from '../model/grid';
import { assemblySteps, heightRank, stepKey } from './steps';

const pos = (col: number, row: number): GridPos => ({ col, row });

function place(doc: BoardDocument, def: FootprintDef, id: string, at: GridPos, designator: string) {
  return addComponent(doc, createComponent(doc, def, { id, position: at, designator }));
}

function sample(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 30,
    rows: 20,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  doc = place(doc, pinHeader, 'j1', pos(1, 1), 'J1');
  doc = place(doc, capacitorElectrolytic, 'c1', pos(5, 1), 'C1');
  doc = place(doc, resistorAxial, 'r10', pos(10, 1), 'R10');
  doc = place(doc, resistorAxial, 'r2', pos(12, 1), 'R2');
  doc = place(doc, dip, 'u1', pos(15, 1), 'U1');
  return {
    ...doc,
    wires: [
      { id: 'top', from: pos(2, 8), to: pos(2, 12), side: 'top' },
      { id: 'bottom', from: pos(9, 9), to: pos(9, 11), side: 'bottom' },
    ],
    cuts: [
      { id: 'k2', kind: 'gap', at: pos(3, 4) },
      { id: 'k1', kind: 'hole', at: pos(7, 2) },
    ],
  };
}

describe('assemblySteps', () => {
  it('orders cuts, bridges, wires and parts from low to high', () => {
    expect(assemblySteps(sample()).map(stepKey)).toEqual([
      'cut:k1',
      'cut:k2',
      'wire:bottom',
      'wire:top',
      'component:r2',
      'component:r10',
      'component:u1',
      'component:c1',
      'component:j1',
    ]);
  });

  it('describes where each step goes', () => {
    const steps = assemblySteps(sample());
    expect(steps[0]?.holes).toEqual(['C8']);
    expect(steps[1]?.holes).toEqual(['E4', 'E5']);
    expect(steps[3]?.holes).toEqual(['I3', 'M3']);
    expect(steps.find((s) => s.id === 'r2')?.holes[0]).toBe('B13');
  });

  it('ranks unknown footprints last', () => {
    expect(heightRank('something-new')).toBeGreaterThan(heightRank('terminal-block'));
  });
});
