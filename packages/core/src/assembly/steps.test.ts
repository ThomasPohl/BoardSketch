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
      'flip:1',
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
    expect(steps[4]?.holes).toEqual(['I3', 'M3']);
    expect(steps.find((s) => s.id === 'r2')?.holes[0]).toBe('B13');
  });

  it('names the side of every step and flips the board where it changes', () => {
    const steps = assemblySteps(sample());
    expect(steps.map((s) => s.side)).toEqual([
      'bottom',
      'bottom',
      'bottom',
      'top',
      'top',
      'top',
      'top',
      'top',
      'top',
      'top',
    ]);
    expect(steps.find((s) => s.kind === 'flip')).toEqual({
      kind: 'flip',
      id: '1',
      holes: [],
      side: 'top',
    });
  });

  it('puts solder blobs on free holes first and blobs on legs or wire ends last', () => {
    const doc = sample();
    const withBlobs: BoardDocument = {
      ...doc,
      wires: [
        ...doc.wires,
        // On the first leg of R2 (B13).
        { id: 'on-leg', from: pos(12, 1), to: pos(12, 2), side: 'bottom', blob: true },
        // On the end of the top-side wire (I3).
        { id: 'on-wire', from: pos(2, 8), to: pos(3, 8), side: 'bottom', blob: true },
        { id: 'free', from: pos(20, 15), to: pos(21, 15), side: 'bottom', blob: true },
      ],
    };
    expect(assemblySteps(withBlobs).map(stepKey)).toEqual([
      'cut:k1',
      'cut:k2',
      'wire:bottom',
      'blob:free',
      'flip:1',
      'wire:top',
      'component:r2',
      'component:r10',
      'component:u1',
      'component:c1',
      'component:j1',
      'flip:2',
      'blob:on-leg',
      'blob:on-wire',
    ]);
  });

  it('needs no flip when everything is on one side', () => {
    const doc = { ...sample(), components: [], wires: [], cuts: [] };
    const blobOnly: BoardDocument = {
      ...doc,
      wires: [{ id: 'b', from: pos(1, 1), to: pos(2, 1), side: 'bottom', blob: true }],
    };
    expect(assemblySteps(blobOnly).map(stepKey)).toEqual(['blob:b']);
    expect(assemblySteps(blobOnly)[0]?.side).toBe('bottom');
  });

  it('ranks unknown footprints last', () => {
    expect(heightRank('something-new')).toBeGreaterThan(heightRank('terminal-block'));
  });
});
