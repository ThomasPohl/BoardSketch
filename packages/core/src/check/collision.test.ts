import { describe, expect, it } from 'vitest';
import { createComponent } from '../edit/actions';
import { capacitorElectrolytic, pinHeader, resistorAxial, to92, to220 } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import { addPos, type GridPos, type Rotation, rotateOffset } from '../model/grid';
import { bodyAreas, overlappingBodies } from './collision';
import { checkLayout } from './layout';

const pos = (col: number, row: number): GridPos => ({ col, row });
const empty = createEmptyDocument({
  cols: 30,
  rows: 20,
  type: 'stripboard',
  stripDirection: 'horizontal',
});

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: GridPos,
  rotation: Rotation = 0,
): BoardDocument {
  const c = createComponent(doc, def, { id, position: at, rotation });
  return { ...doc, components: [...doc.components, c] };
}

describe('overlappingBodies', () => {
  it('flags a capacitor whose round body reaches into a TO-220', () => {
    let doc = place(empty, to220, 'q1', pos(5, 5));
    doc = place(doc, capacitorElectrolytic, 'c1', pos(6, 6));
    expect(overlappingBodies(doc)).toEqual([
      { kind: 'bodies-overlap', componentId: 'q1', otherComponentId: 'c1' },
    ]);
  });

  it('accepts parts with enough distance', () => {
    let doc = place(empty, to220, 'q1', pos(5, 5));
    doc = place(doc, capacitorElectrolytic, 'c1', pos(9, 6));
    expect(overlappingBodies(doc)).toEqual([]);
  });

  it('accepts resistors in neighbouring columns', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(5, 5));
    doc = place(doc, resistorAxial, 'r2', pos(6, 5));
    expect(overlappingBodies(doc)).toEqual([]);
  });

  it('flags two resistors on top of each other', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(5, 5));
    doc = place(doc, resistorAxial, 'r2', pos(5, 6));
    expect(overlappingBodies(doc)).toHaveLength(1);
  });

  it('accepts a TO-92 next to a pin header on either side, in every rotation', () => {
    const rotations: Rotation[] = [0, 90, 180, 270];
    for (const rotation of rotations) {
      for (const side of [-1, 1]) {
        const at = pos(5, 5);
        const header = addPos(at, rotateOffset(pos(side, 0), rotation));
        let doc = place(empty, to92, 'q1', at, rotation);
        doc = place(doc, pinHeader, 'j1', header, rotation);
        expect(overlappingBodies(doc), `rotation ${rotation}, side ${side}`).toEqual([]);
      }
    }
  });

  it('takes the rotation into account', () => {
    const near = (rotation: Rotation) => {
      const withTo220 = place(empty, to220, 'q1', pos(5, 5), rotation);
      return overlappingBodies(place(withTo220, capacitorElectrolytic, 'c1', pos(7, 5))).length;
    };
    expect(near(0)).toBe(0);
    expect(near(90)).toBe(1);
  });

  it('reports each pair once', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(5, 5));
    doc = place(doc, resistorAxial, 'r2', pos(5, 5));
    doc = place(doc, resistorAxial, 'r3', pos(5, 5));
    expect(overlappingBodies(doc).map((h) => [h.componentId, h.otherComponentId])).toEqual([
      ['r1', 'r2'],
      ['r1', 'r3'],
      ['r2', 'r3'],
    ]);
  });

  it('ignores parts with an unknown footprint', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(5, 5));
    doc = place(doc, resistorAxial, 'r2', pos(5, 5));
    const [r1, r2] = doc.components;
    if (!r1 || !r2) {
      throw new Error('setup');
    }
    const unknown = { ...r2, footprint: 'does-not-exist' };
    expect(bodyAreas(unknown)).toEqual([]);
    expect(overlappingBodies({ ...doc, components: [r1, unknown] })).toEqual([]);
  });

  it('is part of the layout checks', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(5, 5));
    doc = place(doc, resistorAxial, 'r2', pos(5, 6));
    expect(checkLayout(doc).map((h) => h.kind)).toContain('bodies-overlap');
  });
});
