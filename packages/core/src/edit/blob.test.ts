import { describe, expect, it } from 'vitest';
import { assemblySteps } from '../assembly/steps';
import { buildBom } from '../bom/bom';
import { derive } from '../derive/derive';
import { createFile, parseFile, serializeFile } from '../file/format';
import { builtinLibrary } from '../library/builtin';
import { type Board, type BoardDocument, createEmptyDocument } from '../model/document';
import { holeKey } from '../model/grid';
import { addWire, joinedByStrip, setBoard, setWireSide, toggleBlob, toggleCut } from './actions';
import { blobTarget, hitTest, selectionBounds } from './hit';
import { insertLine, removeLine } from './lines';

const perfboard: Board = { cols: 10, rows: 8, type: 'perfboard', stripDirection: 'horizontal' };
const empty = createEmptyDocument(perfboard);
const pos = (col: number, row: number) => ({ col, row });

const meta = {
  created: '2026-12-10T08:00:00.000Z',
  modified: '2026-12-10T09:00:00.000Z',
  generator: 'BoardSketch test',
};

function withBlob(doc: BoardDocument = empty, from = pos(2, 2), to = pos(3, 2)) {
  return toggleBlob(doc, { id: 'b', from, to });
}

describe('toggleBlob', () => {
  it('adds a blob on the copper side between adjacent holes', () => {
    const doc = withBlob();
    expect(doc.wires).toEqual([
      { id: 'b', from: pos(2, 2), to: pos(3, 2), side: 'bottom', blob: true },
    ]);
  });

  it('removes the blob between the same holes, in either order', () => {
    const doc = withBlob();
    expect(toggleBlob(doc, { id: 'x', from: pos(3, 2), to: pos(2, 2) }).wires).toEqual([]);
  });

  it('replaces wires between the same two holes, on either side', () => {
    let doc = addWire(empty, { id: 'w', from: pos(3, 2), to: pos(2, 2), side: 'bottom' });
    doc = addWire(doc, { id: 't', from: pos(2, 2), to: pos(3, 2), side: 'top' });
    doc = addWire(doc, { id: 'o', from: pos(2, 2), to: pos(2, 5), side: 'bottom' });
    expect(withBlob(doc).wires.map((w) => w.id)).toEqual(['o', 'b']);
  });

  it('keeps wires out from under a blob', () => {
    const doc = withBlob();
    expect(addWire(doc, { id: 'w', from: pos(3, 2), to: pos(2, 2), side: 'bottom' })).toBe(doc);
    expect(addWire(doc, { id: 't', from: pos(2, 2), to: pos(3, 2), side: 'top' })).toBe(doc);
    const other = addWire(doc, { id: 'o', from: pos(2, 2), to: pos(2, 5), side: 'top' });
    expect(other.wires).toHaveLength(2);
  });

  it('ignores holes that are not horizontally or vertically adjacent', () => {
    expect(withBlob(empty, pos(2, 2), pos(3, 3))).toBe(empty);
    expect(withBlob(empty, pos(2, 2), pos(4, 2))).toBe(empty);
    expect(withBlob(empty, pos(2, 2), pos(2, 2))).toBe(empty);
  });

  it('ignores holes off the board', () => {
    expect(withBlob(empty, pos(9, 2), pos(10, 2))).toBe(empty);
  });

  it('is not available on a breadboard', () => {
    const breadboard = createEmptyDocument({
      ...perfboard,
      cols: 30,
      rows: 17,
      type: 'breadboard',
    });
    expect(withBlob(breadboard)).toBe(breadboard);
  });

  it('works on every soldered board type, where no strip joins the holes yet', () => {
    for (const type of ['stripboard', 'perfboard', 'tripad', 'busboard'] as const) {
      const doc = createEmptyDocument({ ...perfboard, cols: 20, rows: 20, type });
      expect(withBlob(doc, pos(2, 2), pos(2, 3)).wires).toHaveLength(
        joinedByStrip(doc, pos(2, 2), pos(2, 3)) ? 0 : 1,
      );
    }
  });

  it('is not added between holes a strip already joins', () => {
    const stripboard = createEmptyDocument({ ...perfboard, type: 'stripboard' });
    expect(joinedByStrip(stripboard, pos(2, 2), pos(3, 2))).toBe(true);
    expect(withBlob(stripboard, pos(2, 2), pos(3, 2))).toBe(stripboard);
    expect(withBlob(stripboard, pos(3, 2), pos(2, 2))).toBe(stripboard);
    // Across two strips it joins them.
    expect(withBlob(stripboard, pos(2, 2), pos(2, 3)).wires).toHaveLength(1);
  });

  it('can bridge a knife cut in a strip', () => {
    const stripboard = createEmptyDocument({ ...perfboard, type: 'stripboard' });
    const cut = toggleCut(stripboard, { id: 'g', kind: 'gap', at: pos(2, 2) });
    expect(joinedByStrip(cut, pos(3, 2), pos(2, 2))).toBe(false);
    expect(withBlob(cut, pos(2, 2), pos(3, 2)).wires).toHaveLength(1);
  });
});

describe('blobTarget', () => {
  it('joins the two holes left and right of the pointer', () => {
    expect(blobTarget(perfboard, { x: 2.5, y: 3.1 })).toEqual({ from: pos(2, 3), to: pos(3, 3) });
  });

  it('joins the two holes above and below the pointer', () => {
    expect(blobTarget(perfboard, { x: 4.1, y: 5.4 })).toEqual({ from: pos(4, 5), to: pos(4, 6) });
  });

  it('is null near a hole and diagonally between four holes', () => {
    expect(blobTarget(perfboard, { x: 2.1, y: 3 })).toBeNull();
    expect(blobTarget(perfboard, { x: 2.5, y: 3.5 })).toBeNull();
  });

  it('is null off the board and on a breadboard', () => {
    expect(blobTarget(perfboard, { x: 9.5, y: 1 })).toBeNull();
    expect(blobTarget({ ...perfboard, type: 'breadboard' }, { x: 2.5, y: 3 })).toBeNull();
  });
});

describe('solder blobs in the model', () => {
  it('join the nets of both holes without occupying them', () => {
    const model = derive(withBlob());
    expect(model.netOfHole.get(holeKey(pos(2, 2)))).toBe(model.netOfHole.get(holeKey(pos(3, 2))));
    expect(model.occupancy.has(holeKey(pos(2, 2)))).toBe(false);
    expect(model.conflicts).toEqual([]);
  });

  it('can be hit and selected', () => {
    expect(hitTest(withBlob(), { x: 2.5, y: 2 })).toEqual({ kind: 'wire', id: 'b' });
  });

  it('stay on the copper side', () => {
    const doc = withBlob();
    expect(setWireSide(doc, ['b'], 'top')).toBe(doc);
  });

  it('stay when the board type changes', () => {
    const doc = setBoard(withBlob(), { ...perfboard, type: 'stripboard' });
    expect(doc.wires[0]?.blob).toBe(true);
  });
});

describe('solder blobs and line edits', () => {
  it('become a bare wire when a line is inserted between their holes', () => {
    const result = insertLine(withBlob(), 'col', 3, builtinLibrary);
    expect(result.ok && result.doc.wires).toEqual([
      { id: 'b', from: pos(2, 2), to: pos(4, 2), side: 'bottom' },
    ]);
  });

  it('stay blobs when a line is inserted elsewhere', () => {
    const result = insertLine(withBlob(), 'row', 1, builtinLibrary);
    expect(result.ok && result.doc.wires).toEqual([
      { id: 'b', from: pos(2, 3), to: pos(3, 3), side: 'bottom', blob: true },
    ]);
  });

  it('are removed with a line through one of their holes', () => {
    const result = removeLine(withBlob(), 'col', 3, builtinLibrary);
    expect(result.ok && result.doc.wires).toEqual([]);
  });
});

describe('solder blobs in files', () => {
  it('survive saving and loading', () => {
    const doc = withBlob();
    const parsed = parseFile(serializeFile(createFile(doc, meta)));
    expect(parsed.ok && parsed.file.document.wires).toEqual(doc.wires);
  });

  it('are rejected when not adjacent or not on the copper side', () => {
    const doc = withBlob();
    const wire = doc.wires[0];
    if (!wire) {
      throw new Error('blob missing');
    }
    for (const bad of [
      { ...wire, to: pos(4, 2) },
      { ...wire, to: pos(3, 3) },
      { ...wire, side: 'top' as const },
    ]) {
      const parsed = parseFile(serializeFile(createFile({ ...doc, wires: [bad] }, meta)));
      expect(parsed).toEqual({
        ok: false,
        error: { kind: 'invalid', path: 'document.wires[0].blob' },
      });
    }
  });
});

describe('solder blobs when building', () => {
  it('need no wire on the shopping list', () => {
    const doc = addWire(withBlob(), { id: 'w', from: pos(5, 5), to: pos(5, 7), side: 'bottom' });
    const bom = buildBom(doc, builtinLibrary);
    expect(bom.bottomWires.count).toBe(1);
  });

  it('on free holes are built right after the copper-side bridges', () => {
    const doc = addWire(withBlob(), { id: 'w', from: pos(5, 5), to: pos(5, 7), side: 'bottom' });
    expect(assemblySteps(doc).map((s) => `${s.kind}:${s.id}`)).toEqual(['wire:w', 'blob:b']);
  });
});

describe('selectionBounds', () => {
  it('is the box around the selected items with half a hole of padding', () => {
    const doc = toggleCut(withBlob(), { id: 'c', kind: 'hole', at: pos(6, 5) });
    expect(selectionBounds(doc, { components: [], wires: ['b'], cuts: [] })).toEqual({
      minX: 1.55,
      minY: 1.55,
      maxX: 3.45,
      maxY: 2.45,
    });
    expect(selectionBounds(doc, { components: [], wires: ['b'], cuts: ['c'] })).toEqual({
      minX: 1.55,
      minY: 1.55,
      maxX: 6.45,
      maxY: 5.45,
    });
  });

  it('is null when nothing selected exists', () => {
    expect(selectionBounds(empty, { components: ['x'], wires: ['y'], cuts: [] })).toBeNull();
  });
});
