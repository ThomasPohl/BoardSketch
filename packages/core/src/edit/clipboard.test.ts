import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { capacitorCeramic, dip, resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import type { GridPos } from '../model/grid';
import { addComponent, createComponent, type Selection, selectionPoints } from './actions';
import {
  copyItems,
  type Fragment,
  parseFragment,
  pasteItems,
  rotateFragment,
  serializeFragment,
} from './clipboard';
import { commit, createHistory, undo } from './history';
import { selectAll } from './hit';

const pos = (col: number, row: number): GridPos => ({ col, row });

function place(doc: BoardDocument, def: FootprintDef, id: string, at: GridPos, value?: string) {
  const opts = value === undefined ? { id, position: at } : { id, position: at, value };
  return addComponent(doc, createComponent(doc, def, opts));
}

let n = 0;
const ids = () => `id${++n}`;

function sample(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 30,
    rows: 20,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  doc = place(doc, resistorAxial, 'r1', pos(4, 3), '220');
  doc = place(doc, capacitorCeramic, 'c1', pos(8, 5), '100n');
  return {
    ...doc,
    wires: [{ id: 'w1', from: pos(5, 2), to: pos(9, 7), side: 'top' }],
    cuts: [{ id: 'k1', kind: 'gap', at: pos(6, 4) }],
  };
}

describe('copyItems', () => {
  it('moves the copied items to the origin', () => {
    const doc = sample();
    const f = copyItems(doc, selectAll(doc));
    const all: Selection = {
      components: f.components.map((c) => c.id),
      wires: f.wires.map((w) => w.id),
      cuts: f.cuts.map((k) => k.id),
    };
    const points = selectionPoints({ ...doc, ...f }, all);
    expect(Math.min(...points.map((p) => p.col))).toBe(0);
    expect(Math.min(...points.map((p) => p.row))).toBe(0);
  });

  it('copies only the selection', () => {
    const doc = sample();
    const f = copyItems(doc, { components: ['c1'], wires: [], cuts: [] });
    expect(f.components.map((c) => c.id)).toEqual(['c1']);
    expect(f.wires).toEqual([]);
    expect(f.cuts).toEqual([]);
  });
});

describe('pasteItems', () => {
  it('assigns new ids and the next free designators, keeping values and parameters', () => {
    const doc = sample();
    const f = copyItems(doc, selectAll(doc));
    const { doc: pasted, selection } = pasteItems(doc, f, pos(15, 10), ids);
    expect(pasted.components).toHaveLength(4);
    const added = pasted.components.slice(2);
    expect(added.map((c) => c.designator)).toEqual(['R2', 'C2']);
    expect(added.map((c) => c.value)).toEqual(['220', '100n']);
    expect(added[0]?.params).toEqual(doc.components[0]?.params);
    const allIds = [...pasted.components, ...pasted.wires, ...pasted.cuts].map((x) => x.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(selection.components).toEqual(added.map((c) => c.id));
    expect(selection.wires).toHaveLength(1);
    expect(selection.cuts).toHaveLength(1);
  });

  it('keeps designators unique when pasting several times', () => {
    let doc = sample();
    const f = copyItems(doc, selectAll(doc));
    for (let i = 0; i < 3; i++) {
      doc = pasteItems(doc, f, pos(i * 3, 12), ids).doc;
    }
    const designators = doc.components.map((c) => c.designator);
    expect(new Set(designators).size).toBe(designators.length);
    expect(designators.filter((d) => d.startsWith('R')).sort()).toEqual(['R1', 'R2', 'R3', 'R4']);
  });

  it('keeps free-form designators', () => {
    const doc = sample();
    const renamed = {
      ...doc,
      components: doc.components.map((c) => (c.id === 'r1' ? { ...c, designator: 'Rload' } : c)),
    };
    const f = copyItems(renamed, { components: ['r1'], wires: [], cuts: [] });
    const out = pasteItems(renamed, f, pos(20, 10), ids).doc;
    expect(out.components.at(-1)?.designator).toBe('Rload');
  });

  it('places the fragment origin at the offset and preserves the shape', () => {
    const doc = sample();
    const sel = selectAll(doc);
    const f = copyItems(doc, sel);
    const { doc: out, selection } = pasteItems(doc, f, pos(10, 10), ids);
    const before = selectionPoints(doc, sel);
    const after = selectionPoints(out, selection);
    const minCol = Math.min(...before.map((p) => p.col));
    const minRow = Math.min(...before.map((p) => p.row));
    expect(after).toEqual(before.map((p) => pos(p.col - minCol + 10, p.row - minRow + 10)));
  });

  it('is a single undo step', () => {
    const doc = sample();
    const pasted = pasteItems(doc, copyItems(doc, selectAll(doc)), pos(1, 12), ids).doc;
    const h = commit(createHistory(doc), pasted);
    expect(undo(h).present).toBe(doc);
  });

  it('changes nothing for an empty fragment', () => {
    const doc = sample();
    const f = copyItems(doc, { components: [], wires: [], cuts: [] });
    expect(pasteItems(doc, f, pos(0, 0), ids).doc).toBe(doc);
  });

  it('pasted copies are electrically like the originals', () => {
    let doc = createEmptyDocument({
      cols: 40,
      rows: 10,
      type: 'stripboard',
      stripDirection: 'vertical',
    });
    doc = place(doc, dip, 'u1', pos(2, 2));
    const f = copyItems(doc, selectAll(doc));
    const out = pasteItems(doc, f, pos(20, 2), ids).doc;
    expect(derive(out).conflicts).toEqual([]);
    const [a, b] = out.components.map((c) => resolvePins(c).map((p) => p.pos));
    expect(b).toEqual(a?.map((p) => pos(p.col + 18, p.row)));
  });
});

describe('rotateFragment', () => {
  it('turns the fragment and keeps it at the origin; four turns are the identity', () => {
    const doc = sample();
    const f = copyItems(doc, selectAll(doc));
    let r: Fragment = f;
    for (let i = 0; i < 4; i++) {
      r = rotateFragment(r);
      const all = {
        components: r.components.map((c) => c.id),
        wires: r.wires.map((w) => w.id),
        cuts: r.cuts.map((k) => k.id),
      };
      const points = selectionPoints({ ...doc, ...r }, all);
      expect(Math.min(...points.map((p) => p.col))).toBe(0);
      expect(Math.min(...points.map((p) => p.row))).toBe(0);
    }
    expect(r).toEqual(f);
  });
});

describe('serializeFragment / parseFragment', () => {
  it('round-trips', () => {
    const doc = sample();
    const f = copyItems(doc, selectAll(doc));
    expect(parseFragment(serializeFragment(f))).toEqual(f);
  });

  it('rejects anything else', () => {
    expect(parseFragment('hello')).toBeNull();
    expect(parseFragment('{"format":"boardsketch","version":1}')).toBeNull();
    const broken = { format: 'boardsketch-fragment', version: 1, components: [{}], wires: [] };
    expect(parseFragment(JSON.stringify(broken))).toBeNull();
  });
});
