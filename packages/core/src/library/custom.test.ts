import { describe, expect, it } from 'vitest';
import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { addComponent, createComponent } from '../edit/actions';
import { copyItems, pasteItems } from '../edit/clipboard';
import {
  createFile,
  type FileMeta,
  parseFile,
  parseFootprint,
  serializeFile,
  serializeFootprint,
} from '../file/format';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { CustomFootprint, FootprintDef } from '../model/footprint';
import { builtinLibrary } from './builtin';
import {
  footprintProblems,
  isFootprintUsed,
  libraryOf,
  newCustomFootprint,
  nextPinId,
  normalizeFootprint,
  removeCustomFootprint,
  saveCustomFootprint,
  togglePin,
} from './custom';

const relay: CustomFootprint = {
  id: 'custom:relay',
  name: 'Relay SRD-05',
  category: 'electromechanical',
  designatorPrefix: 'K',
  pins: [
    { id: '1', name: 'COIL1', offset: { col: 0, row: 0 } },
    { id: '2', name: 'COIL2', offset: { col: 0, row: 4 } },
    { id: '3', name: 'COM', offset: { col: 6, row: 2 } },
  ],
  body: [
    { kind: 'rect', x: -1, y: -1, w: 8, h: 6, r: 0.2 },
    { kind: 'circle', cx: 3, cy: 2, r: 0.4, style: 'mark' },
    { kind: 'line', x1: 0, y1: 0, x2: 6, y2: 2 },
    { kind: 'text', x: 3, y: 4, text: '~' },
  ],
};

const empty = () =>
  createEmptyDocument({ cols: 30, rows: 20, type: 'stripboard', stripDirection: 'horizontal' });

function defOf(doc: BoardDocument, id: string): FootprintDef {
  const def = libraryOf(doc).get(id);
  if (!def) {
    throw new Error(`no footprint ${id}`);
  }
  return def;
}

function withRelay(at = { col: 2, row: 2 }): BoardDocument {
  const doc = saveCustomFootprint(empty(), relay);
  return addComponent(doc, createComponent(doc, defOf(doc, relay.id), { id: 'k1', position: at }));
}

const meta: FileMeta = { created: '', modified: '', generator: 'test' };

describe('custom footprint library', () => {
  it('is the built-in library without custom footprints', () => {
    expect(libraryOf(empty())).toBe(builtinLibrary);
  });

  it('adds custom footprints to the built-in ones, once per list', () => {
    const doc = saveCustomFootprint(empty(), relay);
    const library = libraryOf(doc);
    expect(library.get('dip')).toBe(builtinLibrary.get('dip'));
    expect(library.get(relay.id)?.name).toBe('Relay SRD-05');
    expect(libraryOf({ ...doc })).toBe(library);
  });

  it('places a custom footprint like a built-in one', () => {
    const doc = withRelay();
    const k1 = doc.components[0];
    expect(k1?.designator).toBe('K1');
    expect(k1?.pins).toEqual(relay.pins);
    const model = derive(doc, libraryOf(doc));
    expect(model.unknownFootprints).toEqual([]);
    expect(model.outdatedComponents).toEqual([]);
  });

  it('updates placed components when the footprint is saved again', () => {
    const doc = withRelay();
    const moved = { ...relay, pins: [...relay.pins, { id: '4', offset: { col: 6, row: 4 } }] };
    const next = saveCustomFootprint(doc, moved);
    expect(next.footprints).toHaveLength(1);
    expect(next.components[0]?.pins).toHaveLength(4);
    expect(derive(next, libraryOf(next)).outdatedComponents).toEqual([]);
  });

  it('removes only unused footprints', () => {
    const used = withRelay();
    expect(isFootprintUsed(used, relay.id)).toBe(true);
    expect(removeCustomFootprint(used, relay.id)).toBe(used);
    const unused = saveCustomFootprint(empty(), relay);
    const removed = removeCustomFootprint(unused, relay.id);
    expect(removed.footprints).toBeUndefined();
    expect(removeCustomFootprint(removed, relay.id)).toBe(removed);
  });

  it('collides with its body', () => {
    let doc = withRelay();
    doc = addComponent(
      doc,
      createComponent(doc, defOf(doc, relay.id), { id: 'k2', position: { col: 5, row: 3 } }),
    );
    expect(overlappingBodies(doc)).toHaveLength(1);
  });
});

describe('editing custom footprints', () => {
  it('moves pin 1 to the origin together with the body', () => {
    const shifted = {
      ...relay,
      pins: relay.pins.map((p) => ({
        ...p,
        offset: { col: p.offset.col + 2, row: p.offset.row + 1 },
      })),
      body: [{ kind: 'rect' as const, x: 1, y: 0, w: 8, h: 6 }],
    };
    const n = normalizeFootprint(shifted);
    expect(n.pins.map((p) => p.offset)).toEqual(relay.pins.map((p) => p.offset));
    expect(n.body).toEqual([{ kind: 'rect', x: -1, y: -1, w: 8, h: 6 }]);
    expect(normalizeFootprint(relay)).toBe(relay);
  });

  it('toggles pins with the next free number', () => {
    const fp = newCustomFootprint('x', 'Test');
    expect(fp.id).toBe('custom:x');
    const three = togglePin(fp, { col: 2, row: 0 });
    expect(three.pins.map((p) => p.id)).toEqual(['1', '2', '3']);
    const without1 = togglePin(three, { col: 0, row: 0 });
    expect(without1.pins.map((p) => p.id)).toEqual(['2', '3']);
    expect(nextPinId(without1.pins)).toBe('1');
  });

  it('reports what keeps a footprint from being saved', () => {
    expect(footprintProblems(relay)).toEqual([]);
    expect(
      footprintProblems({
        ...relay,
        name: ' ',
        designatorPrefix: 'K1',
        pins: [
          { id: '1', offset: { col: 0, row: 0 } },
          { id: '1', offset: { col: 0, row: 0 } },
          { id: '', offset: { col: 1, row: 0 } },
        ],
      }),
    ).toEqual([
      'no-name',
      'invalid-prefix',
      'empty-pin-id',
      'duplicate-pin-id',
      'duplicate-pin-position',
    ]);
    expect(footprintProblems({ ...relay, pins: [] })).toContain('no-pins');
  });
});

describe('custom footprints in files and the clipboard', () => {
  it('round-trips a document with custom footprints', () => {
    const doc = withRelay();
    const result = parseFile(serializeFile(createFile(doc, meta)));
    expect(result.ok && result.file.document).toEqual(doc);
  });

  it('rejects custom footprints with built-in ids or invalid shapes', () => {
    const raw = JSON.parse(serializeFile(createFile(withRelay(), meta)));
    const withFootprint = (patch: Record<string, unknown>) =>
      parseFile(
        JSON.stringify({
          ...raw,
          document: { ...raw.document, footprints: [{ ...relay, ...patch }] },
        }),
      );
    expect(withFootprint({ id: 'dip' })).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.footprints[0].id' },
    });
    expect(withFootprint({ body: [{ kind: 'circle', cx: 0, cy: 0, r: -1 }] })).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.footprints[0].body[0].r' },
    });
    expect(withFootprint({ category: 'robot' })).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.footprints[0].category' },
    });
  });

  it('exports and imports a single footprint', () => {
    expect(parseFootprint(serializeFootprint(relay))).toEqual(relay);
    expect(parseFootprint('{}')).toBeNull();
    expect(parseFootprint('nope')).toBeNull();
  });

  it('takes the footprints of copied parts along to another document', () => {
    const source = withRelay();
    const fragment = copyItems(source, { components: ['k1'], wires: [], cuts: [] });
    expect(fragment.footprints).toEqual([relay]);
    let n = 0;
    const pasted = pasteItems(empty(), fragment, { col: 1, row: 1 }, () => `p${++n}`).doc;
    expect(pasted.footprints).toEqual([relay]);
    // A document that has the footprint keeps its own version.
    const own = saveCustomFootprint(empty(), { ...relay, name: 'Mine' });
    const kept = pasteItems(own, fragment, { col: 1, row: 1 }, () => `q${++n}`).doc;
    expect(kept.footprints?.map((f) => f.name)).toEqual(['Mine']);
  });
});
