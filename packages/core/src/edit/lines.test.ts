import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolvePins } from '../derive/pins';
import {
  builtinLibrary,
  capacitorCeramic,
  diodeAxial,
  dip,
  resistorAxial,
  to220,
} from '../library/builtin';
import { type BoardDocument, type ComponentInstance, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import { type GridPos, holeKey, type Rotation } from '../model/grid';
import { sameCircuit } from '../optimize/connectivity';
import { addComponent, addWire, createComponent, toggleCut } from './actions';
import { insertLine, itemsOnLine, type LineEditResult, removeLine } from './lines';

const board = {
  cols: 20,
  rows: 10,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};
const empty = createEmptyDocument(board);
const pos = (col: number, row: number) => ({ col, row });
const lib = builtinLibrary;

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: { col: number; row: number },
  rotation: Rotation = 0,
  params: Record<string, number> = {},
): BoardDocument {
  return addComponent(doc, createComponent(doc, def, { id, position: at, rotation, params }));
}

const pinsOf = (doc: BoardDocument, id: string) => {
  const c = doc.components.find((x) => x.id === id);
  return c ? resolvePins(c).map((p) => holeKey(p.pos)) : [];
};

function ok(r: LineEditResult) {
  if (!r.ok) {
    throw new Error(`blocked: ${r.reason} ${r.components.join(',')}`);
  }
  return r;
}

describe('insertLine', () => {
  it('moves everything from the index on and grows the board', () => {
    let doc = place(empty, resistorAxial, 'r', pos(5, 2));
    doc = addWire(doc, { id: 'w', from: pos(1, 1), to: pos(8, 1), side: 'top' });
    doc = toggleCut(doc, { id: 'k', kind: 'hole', at: pos(6, 3) });
    const r = ok(insertLine(doc, 'col', 3, lib));
    expect(r.doc.board).toEqual({ ...board, cols: 21 });
    expect(pinsOf(r.doc, 'r')).toEqual(['6,2', '6,6']);
    expect(r.doc.wires[0]).toMatchObject({ from: pos(1, 1), to: pos(9, 1) });
    expect(r.doc.cuts[0]?.at).toEqual(pos(7, 3));
    expect(r.stretched).toEqual([]);
  });

  it('can insert before the first and after the last line', () => {
    const doc = place(empty, resistorAxial, 'r', pos(0, 0));
    expect(pinsOf(ok(insertLine(doc, 'row', 0, lib)).doc, 'r')).toEqual(['0,1', '0,5']);
    const end = ok(insertLine(doc, 'row', 10, lib));
    expect(end.doc.board.rows).toBe(11);
    expect(pinsOf(end.doc, 'r')).toEqual(['0,0', '0,4']);
  });

  it('stretches a two-lead part with a pitch that spans the new line', () => {
    const doc = place(empty, resistorAxial, 'r', pos(2, 2));
    const r = ok(insertLine(doc, 'row', 4, lib));
    expect(r.stretched).toEqual(['r']);
    expect(r.doc.components[0]?.params.pitch).toBe(5);
    expect(pinsOf(r.doc, 'r')).toEqual(['2,2', '2,7']);
  });

  it('stretches rotated parts, keeping each pin in its hole', () => {
    for (const rotation of [90, 180, 270] as const) {
      const doc = place(empty, resistorAxial, 'r', pos(8, 4), rotation);
      const [p1, p2] = resolvePins(doc.components[0] as ComponentInstance).map((p) => p.pos);
      const axis = rotation === 180 ? 'row' : 'col';
      const coord = (p: GridPos | undefined) => (axis === 'col' ? (p?.col ?? 0) : (p?.row ?? 0));
      const index = Math.min(coord(p1), coord(p2)) + 2;
      const r = ok(insertLine(doc, axis, index, lib));
      expect(r.stretched).toEqual(['r']);
      const moved = (p: GridPos | undefined) =>
        p &&
        holeKey(
          coord(p) >= index ? (axis === 'col' ? pos(p.col + 1, p.row) : pos(p.col, p.row + 1)) : p,
        );
      expect(pinsOf(r.doc, 'r')).toEqual([moved(p1), moved(p2)]);
    }
  });

  it('is blocked by parts with a fixed pin spacing', () => {
    let doc = place(empty, dip, 'u', pos(4, 2));
    doc = place(doc, to220, 'q', pos(12, 2));
    const r = insertLine(doc, 'row', 3, lib);
    expect(r).toEqual({ ok: false, reason: 'fixed-spacing', components: ['u', 'q'] });
    // between the two pin rows of the DIP
    expect(insertLine(doc, 'col', 6, lib)).toMatchObject({ ok: false, components: ['u'] });
    // outside of both parts
    expect(insertLine(doc, 'col', 2, lib).ok).toBe(true);
  });

  it('is blocked when the pitch would leave its range', () => {
    // diode: pitch 3–10
    const doc = place(empty, diodeAxial, 'd', pos(1, 0), 0, { pitch: 10 });
    expect(insertLine(doc, 'row', 1, lib)).toMatchObject({ ok: false, components: ['d'] });
    const shorter = place(empty, diodeAxial, 'd', pos(1, 0), 0, { pitch: 9 });
    expect(ok(insertLine(shorter, 'row', 1, lib)).doc.components[0]?.params.pitch).toBe(10);
  });

  it('keeps outdated parts rigid', () => {
    const doc = place(empty, resistorAxial, 'r', pos(2, 2));
    const outdated = {
      ...doc,
      components: doc.components.map((c) => ({ ...c, params: { ...c.params, pitch: 6 } })),
    };
    expect(insertLine(outdated, 'row', 3, lib)).toMatchObject({ ok: false, components: ['r'] });
  });
});

describe('removeLine', () => {
  it('lists and drops parts and wires on the line', () => {
    let doc = place(empty, resistorAxial, 'r', pos(5, 2));
    doc = place(doc, resistorAxial, 's', pos(9, 2));
    doc = addWire(doc, { id: 'w', from: pos(5, 0), to: pos(8, 0), side: 'top' });
    doc = addWire(doc, { id: 'v', from: pos(1, 0), to: pos(9, 0), side: 'bottom' });
    expect(itemsOnLine(doc, 'col', 5)).toEqual({ components: ['r'], wires: ['w'], cuts: [] });
    const r = ok(removeLine(doc, 'col', 5, lib));
    expect(r.removed).toEqual({ components: ['r'], wires: ['w'], cuts: [] });
    expect(r.doc.components.map((c) => c.id)).toEqual(['s']);
    expect(pinsOf(r.doc, 's')).toEqual(['8,2', '8,6']);
    expect(r.doc.wires).toEqual([{ id: 'v', from: pos(1, 0), to: pos(8, 0), side: 'bottom' }]);
    expect(r.doc.board.cols).toBe(19);
  });

  it('shrinks a two-lead part whose pins lie on both sides', () => {
    const doc = place(empty, capacitorCeramic, 'c', pos(3, 1)); // pitch 2: rows 1 and 3
    const r = ok(removeLine(doc, 'row', 2, lib));
    expect(r.stretched).toEqual(['c']);
    expect(r.doc.components[0]?.params.pitch).toBe(1);
    expect(pinsOf(r.doc, 'c')).toEqual(['3,1', '3,2']);
  });

  it('is blocked when a part cannot shrink', () => {
    const doc = place(empty, diodeAxial, 'd', pos(3, 1), 0, { pitch: 3 }); // the minimum
    expect(removeLine(doc, 'row', 2, lib)).toEqual({
      ok: false,
      reason: 'fixed-spacing',
      components: ['d'],
    });
    const ic = place(empty, dip, 'u', pos(0, 0));
    expect(removeLine(ic, 'col', 1, lib)).toMatchObject({ ok: false, components: ['u'] });
  });

  it('keeps the last line', () => {
    const doc = createEmptyDocument({ ...board, rows: 1 });
    expect(removeLine(doc, 'row', 0, lib)).toEqual({
      ok: false,
      reason: 'board-size',
      components: [],
    });
  });

  it('turns cuts on the line into a gap when the strip runs across it', () => {
    let doc = toggleCut(empty, { id: 'h', kind: 'hole', at: pos(5, 1) });
    doc = toggleCut(doc, { id: 'g', kind: 'gap', at: pos(5, 2) });
    doc = toggleCut(doc, { id: 'x', kind: 'hole', at: pos(5, 3) });
    doc = toggleCut(doc, { id: 'y', kind: 'gap', at: pos(4, 3) });
    const r = ok(removeLine(doc, 'col', 5, lib));
    expect(r.doc.cuts).toEqual([
      { id: 'h', kind: 'gap', at: pos(4, 1) },
      { id: 'g', kind: 'gap', at: pos(4, 2) },
      // row 3 already had a gap in front of the line
      { id: 'y', kind: 'gap', at: pos(4, 3) },
    ]);
  });

  it('drops cuts that would separate nothing', () => {
    let doc = toggleCut(empty, { id: 'a', kind: 'hole', at: pos(0, 1) });
    doc = toggleCut(doc, { id: 'b', kind: 'hole', at: pos(19, 1) });
    doc = toggleCut(doc, { id: 'c', kind: 'gap', at: pos(18, 2) });
    expect(ok(removeLine(doc, 'col', 0, lib)).doc.cuts.map((k) => k.id)).toEqual(['b', 'c']);
    expect(ok(removeLine(doc, 'col', 19, lib)).doc.cuts.map((k) => k.id)).toEqual(['a']);
    // rows lie along horizontal strips: cuts on a removed row just go
    expect(ok(removeLine(doc, 'row', 1, lib)).doc.cuts.map((k) => k.id)).toEqual(['c']);
  });

  it('works the same on vertical strips', () => {
    const vertical = createEmptyDocument({
      ...board,
      type: 'stripboard',
      stripDirection: 'vertical',
    });
    const doc = toggleCut(vertical, { id: 'h', kind: 'hole', at: pos(2, 4) });
    expect(ok(removeLine(doc, 'row', 4, lib)).doc.cuts).toEqual([
      { id: 'h', kind: 'gap', at: pos(2, 3) },
    ]);
    expect(ok(removeLine(doc, 'col', 2, lib)).doc.cuts).toEqual([]);
  });
});

describe('line edits – properties', () => {
  const at = fc.record({
    col: fc.integer({ min: 0, max: 19 }),
    row: fc.integer({ min: 0, max: 9 }),
  });
  const rotation = fc.constantFrom<Rotation>(0, 90, 180, 270);
  const arbDoc = fc
    .record({
      r: at,
      rr: rotation,
      c: at,
      cr: rotation,
      u: at,
      w1: at,
      w2: at,
      cuts: fc.array(fc.record({ at, hole: fc.boolean() }), { maxLength: 6 }),
    })
    .map(({ r, rr, c, cr, u, w1, w2, cuts }) => {
      let doc = place(empty, resistorAxial, 'r', r, rr);
      doc = place(doc, capacitorCeramic, 'c', c, cr);
      doc = place(doc, dip, 'u', u);
      doc = addWire(doc, { id: 'w', from: w1, to: w2, side: 'top' });
      cuts.forEach((k, i) => {
        doc = toggleCut(doc, { id: `k${i}`, kind: k.hole ? 'hole' : 'gap', at: k.at });
      });
      return doc;
    });
  const axis = fc.constantFrom<'col' | 'row'>('col', 'row');

  it('inserting keeps the circuit, and removing the new line restores the document', () => {
    fc.assert(
      fc.property(arbDoc, axis, fc.integer({ min: 0, max: 20 }), (doc, ax, i) => {
        const index = Math.min(i, ax === 'col' ? doc.board.cols : doc.board.rows);
        const inserted = insertLine(doc, ax, index, lib);
        fc.pre(inserted.ok);
        if (!inserted.ok) {
          return;
        }
        expect(sameCircuit(inserted.doc, doc)).toBe(true);
        expect(itemsOnLine(inserted.doc, ax, index)).toEqual({
          components: [],
          wires: [],
          cuts: [],
        });
        const back = removeLine(inserted.doc, ax, index, lib);
        expect(back.ok && back.doc).toEqual(doc);
      }),
    );
  });

  it('removing a line without parts or wires keeps the circuit', () => {
    fc.assert(
      fc.property(arbDoc, axis, fc.integer({ min: 0, max: 19 }), (doc, ax, i) => {
        const index = Math.min(i, (ax === 'col' ? doc.board.cols : doc.board.rows) - 1);
        const on = itemsOnLine(doc, ax, index);
        fc.pre(on.components.length === 0 && on.wires.length === 0);
        const r = removeLine(doc, ax, index, lib);
        fc.pre(r.ok);
        if (r.ok) {
          expect(r.removed.components).toEqual([]);
          expect(sameCircuit(r.doc, doc)).toBe(true);
        }
      }),
    );
  });
});
