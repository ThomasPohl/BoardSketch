import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { createComponent } from '../edit/actions';
import { dip, resistorAxial, to220 } from '../library/builtin';
import { type Board, type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import type { GridPos, Rotation } from '../model/grid';
import { cutStripsUnderIcs } from './ic-cuts';
import {
  checkLayout,
  icsPossiblyRotated,
  pinsShortedToThemselves,
  redundantCuts,
  redundantWires,
} from './layout';

const H: Board = { cols: 20, rows: 12, stripDirection: 'horizontal' };
const pos = (col: number, row: number): GridPos => ({ col, row });

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: GridPos,
  opts: { rotation?: Rotation; value?: string; params?: Record<string, number> } = {},
): BoardDocument {
  const c = createComponent(doc, def, { id, position: at, ...opts });
  return { ...doc, components: [...doc.components, c] };
}

const empty = createEmptyDocument(H);

describe('pinsShortedToThemselves', () => {
  it('flags a resistor lying along a strip', () => {
    const doc = place(empty, resistorAxial, 'r1', pos(8, 2), { rotation: 90 });
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([
      { kind: 'pin-shorted-to-itself', componentId: 'r1', pinIds: ['1', '2'] },
    ]);
  });

  it('accepts a resistor across strips', () => {
    const doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([]);
  });

  it('accepts a resistor along a strip with a cut in between', () => {
    const placed = place(empty, resistorAxial, 'r1', pos(8, 2), { rotation: 90 });
    const doc = { ...placed, cuts: [{ id: 'k', kind: 'gap' as const, at: pos(6, 2) }] };
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([]);
  });
});

describe('icsPossiblyRotated', () => {
  it('flags a regulator whose GND shares a net with its output', () => {
    // Pins 1–3 in a column, each on its own strip.
    let doc = place(empty, to220, 'u1', pos(5, 2), { value: '7805' });
    // Wire GND (pin 2) to OUT (pin 3) by mistake.
    doc = { ...doc, wires: [{ id: 'w', from: pos(8, 3), to: pos(8, 4), side: 'top' }] };
    const hints = icsPossiblyRotated(doc, derive(doc));
    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatchObject({ kind: 'ic-possibly-rotated', componentId: 'u1' });
  });

  it('is quiet for a correctly wired regulator', () => {
    const doc = place(empty, to220, 'u1', pos(5, 2), { value: '7805' });
    expect(icsPossiblyRotated(doc, derive(doc))).toEqual([]);
  });

  it('flags a 555 whose GND pin sits on the supply rail of another IC', () => {
    let doc = place(empty, dip, 'u1', pos(2, 2), { value: 'NE555', params: { pins: 8 } });
    doc = place(doc, dip, 'u2', pos(10, 2), { value: 'NE555', params: { pins: 8 } });
    let n = 0;
    doc = cutStripsUnderIcs(doc, ['u1', 'u2'], () => `k${++n}`);
    // U1 pin 1 (GND, row 2 left) and U2 pin 8 (VCC, row 2 right) share strip 2.
    const hints = icsPossiblyRotated(doc, derive(doc));
    expect(hints.map((h) => h.componentId).sort()).toEqual(['u1', 'u2']);
  });
});

describe('redundantCuts', () => {
  it('flags a cut on an empty strip', () => {
    const doc: BoardDocument = { ...empty, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }] };
    expect(redundantCuts(doc, derive(doc))).toEqual([{ kind: 'redundant-cut', cutId: 'k' }]);
  });

  it('keeps a cut that separates two pins', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    doc = place(doc, resistorAxial, 'r2', pos(6, 2));
    doc = { ...doc, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 2) }] };
    expect(redundantCuts(doc, derive(doc))).toEqual([]);
  });

  it('flags the second of two cuts on the same section', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    doc = place(doc, resistorAxial, 'r2', pos(8, 2));
    doc = {
      ...doc,
      cuts: [
        { id: 'a', kind: 'gap', at: pos(4, 2) },
        { id: 'b', kind: 'hole', at: pos(6, 2) },
      ],
    };
    // Each cut alone separates R1 from R2, so each is redundant given the other.
    expect(redundantCuts(doc, derive(doc)).map((h) => h.cutId)).toEqual(['a', 'b']);
  });
});

describe('redundantWires', () => {
  it('flags a wire along its own strip', () => {
    const doc: BoardDocument = {
      ...empty,
      wires: [{ id: 'w', from: pos(1, 1), to: pos(3, 1), side: 'top' }],
    };
    expect(redundantWires(doc)).toEqual([{ kind: 'redundant-wire', wireId: 'w' }]);
  });

  it('keeps a wire between strips', () => {
    const doc: BoardDocument = {
      ...empty,
      wires: [{ id: 'w', from: pos(1, 1), to: pos(1, 3), side: 'top' }],
    };
    expect(redundantWires(doc)).toEqual([]);
  });
});

describe('checkLayout', () => {
  it('lists warnings before infos', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(8, 8), { rotation: 90 });
    doc = { ...doc, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }] };
    expect(checkLayout(doc).map((h) => h.kind)).toEqual([
      'pin-shorted-to-itself',
      'redundant-cut',
    ]);
  });

  it('does not double-report an IC with shorted rows as rotated', () => {
    const doc = place(empty, dip, 'u1', pos(2, 2), { value: 'NE555', params: { pins: 8 } });
    const kinds = checkLayout(doc).map((h) => h.kind);
    expect(kinds).toContain('ic-rows-shorted');
    expect(kinds).not.toContain('ic-possibly-rotated');
  });
});
