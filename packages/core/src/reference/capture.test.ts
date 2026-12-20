import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { addComponent, createComponent } from '../edit/actions';
import { createFile, parseFile, serializeFile } from '../file/format';
import { resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { GridPos } from '../model/grid';
import { referenceFromBoard } from './capture';
import { compareWithReference, isCheckClean } from './compare';
import { setReference } from './document';

const pos = (col: number, row: number): GridPos => ({ col, row });
const AT = '2026-12-20T12:00:00.000Z';

/** R1 (rows 1–5) and R2 (rows 5–9) in series on strip 5; horizontal strips. */
function board(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 20,
    rows: 12,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  for (const [id, col, row, designator, value] of [
    ['r1', 2, 1, 'R1', '4k7'],
    ['r2', 6, 5, 'R2', '10k'],
  ] as const) {
    const opts = { id, position: pos(col, row), designator, value };
    doc = addComponent(doc, createComponent(doc, resistorAxial, opts));
  }
  return doc;
}

const captured = (doc: BoardDocument) =>
  setReference(doc, referenceFromBoard(doc, derive(doc), AT));
const check = (doc: BoardDocument) => {
  if (!doc.reference) {
    throw new Error('no reference');
  }
  return compareWithReference(doc, derive(doc), doc.reference);
};
const edit = (doc: BoardDocument, id: string, change: object): BoardDocument => ({
  ...doc,
  components: doc.components.map((c) => (c.id === id ? { ...c, ...change } : c)),
});

describe('referenceFromBoard', () => {
  it('captures every pin in exactly one net', () => {
    const ref = referenceFromBoard(board(), derive(board()), AT);
    expect(ref.capturedAt).toBe(AT);
    expect(ref.components).toEqual([
      { ref: 'R1', id: 'r1', value: '4k7', footprint: 'resistor-axial' },
      { ref: 'R2', id: 'r2', value: '10k', footprint: 'resistor-axial' },
    ]);
    const nodes = ref.nets.flatMap((n) => n.nodes.map((x) => `${x.ref}.${x.pin}`));
    expect(nodes.sort()).toEqual(['R1.1', 'R1.2', 'R2.1', 'R2.2']);
    expect(new Set(ref.nets.map((n) => n.name)).size).toBe(ref.nets.length);
  });

  it('matches the board it was captured from', () => {
    expect(isCheckClean(check(captured(board())))).toBe(true);
  });

  it('stays clean when only the routing changes', () => {
    let doc = captured(board());
    // Cut strip 5 between the resistors and bridge the cut with a wire.
    doc = {
      ...doc,
      cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }],
      wires: [{ id: 'w', from: pos(3, 5), to: pos(5, 5), side: 'top' }],
    };
    expect(isCheckClean(check(doc))).toBe(true);
  });

  it('ignores renamed parts', () => {
    const doc = edit(edit(captured(board()), 'r1', { designator: 'R7' }), 'r2', {
      designator: 'R1',
    });
    expect(isCheckClean(check(doc))).toBe(true);
  });

  it('reports changed values, but not another notation of the same value', () => {
    const base = captured(board());
    expect(check(edit(base, 'r2', { value: '22k' })).valueMismatches).toEqual([
      { componentId: 'r2', expected: '10k', actual: '22k' },
    ]);
    expect(isCheckClean(check(edit(base, 'r1', { value: '4.7k' })))).toBe(true);
  });

  it('reports a pin that was unconnected and is now connected as a short', () => {
    let doc = captured(board());
    // R1 pin 1 is alone on strip 1; bridge strip 1 to strip 5.
    doc = { ...doc, wires: [{ id: 'w', from: pos(15, 1), to: pos(15, 5), side: 'top' }] };
    const c = check(doc);
    expect(c.shorts).toHaveLength(1);
    expect(c.shorts[0]?.nets).toContain('R1.1');
  });

  it('reports an open connection', () => {
    const doc = { ...captured(board()), cuts: [{ id: 'k', kind: 'gap' as const, at: pos(4, 5) }] };
    expect(check(doc).opens).toHaveLength(1);
  });

  it('reports added and removed parts', () => {
    const base = captured(board());
    const removed = { ...base, components: base.components.filter((c) => c.id !== 'r2') };
    expect(check(removed).missing).toEqual(['R2']);
    const opts = { id: 'r3', position: pos(12, 2), designator: 'R3', value: '1k' };
    const added = addComponent(base, createComponent(base, resistorAxial, opts));
    expect(check(added).extra).toEqual(['r3']);
  });

  it('matches a new part with a free designator when the old one is gone', () => {
    const base = captured(board());
    const without = { ...base, components: base.components.filter((c) => c.id !== 'r2') };
    const opts = { id: 'r9', position: pos(6, 5), designator: 'R2', value: '10k' };
    const doc = addComponent(without, createComponent(without, resistorAxial, opts));
    expect(isCheckClean(check(doc))).toBe(true);
  });

  it('survives saving and loading', () => {
    const doc = captured(board());
    const file = createFile(doc, { created: '', modified: '', generator: 'test' });
    const parsed = parseFile(serializeFile(file));
    expect(parsed.ok && parsed.file.document.reference).toEqual(doc.reference);
  });
});
