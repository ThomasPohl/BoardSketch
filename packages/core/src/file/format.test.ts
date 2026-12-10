import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addComponent, addWire, createComponent, toggleCut } from '../edit/actions';
import { dip, resistorAxial } from '../library/builtin';
import { BOARD_TYPES } from '../model/board';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import {
  createFile,
  FILE_FORMAT,
  FILE_LIMITS,
  FILE_VERSION,
  type FileMeta,
  parseFile,
  serializeFile,
} from './format';

const meta: FileMeta = {
  title: 'Test',
  created: '2026-11-29T08:00:00.000Z',
  modified: '2026-11-29T09:00:00.000Z',
  generator: 'BoardSketch test',
};

function sampleDocument(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 20,
    rows: 10,
    type: 'stripboard',
    stripDirection: 'vertical',
  });
  doc = addComponent(doc, createComponent(doc, dip, { id: 'u1', position: { col: 5, row: 2 } }));
  doc = addComponent(
    doc,
    createComponent(doc, resistorAxial, {
      id: 'r1',
      position: { col: 1, row: 1 },
      rotation: 90,
      value: '10k',
    }),
  );
  doc = addWire(doc, { id: 'w1', from: { col: 0, row: 0 }, to: { col: 0, row: 5 }, side: 'top' });
  doc = toggleCut(doc, { id: 'c1', kind: 'gap', at: { col: 3, row: 3 } });
  return toggleCut(doc, { id: 'c2', kind: 'hole', at: { col: 4, row: 4 } });
}

const raw = (doc: BoardDocument = sampleDocument()) =>
  JSON.parse(serializeFile(createFile(doc, meta))) as Record<string, unknown> & {
    document: {
      board: Record<string, unknown>;
      components: Record<string, unknown>[];
      wires: Record<string, unknown>[];
      cuts: Record<string, unknown>[];
    };
  };

function item(list: Record<string, unknown>[], i: number): Record<string, unknown> {
  const found = list[i];
  if (!found) {
    throw new Error(`No item ${i}`);
  }
  return found;
}

const parseRaw = (value: unknown) => parseFile(JSON.stringify(value));

describe('file format', () => {
  it('round-trips a document', () => {
    const doc = sampleDocument();
    const result = parseFile(serializeFile(createFile(doc, meta)));
    expect(result).toEqual({ ok: true, file: createFile(doc, meta) });
  });

  it('writes format and version first, pretty-printed', () => {
    const text = serializeFile(createFile(sampleDocument(), meta));
    const head = `{\n  "format": "${FILE_FORMAT}",\n  "version": ${FILE_VERSION},`;
    expect(text.startsWith(head)).toBe(true);
  });

  it('keeps the schematic part of a component', () => {
    const doc = sampleDocument();
    const withPart = {
      ...doc,
      components: doc.components.map((c) => (c.id === 'u1' ? { ...c, part: 'ne555' } : c)),
    };
    const result = parseFile(serializeFile(createFile(withPart, meta)));
    expect(result.ok && result.file.document.components[0]?.part).toBe('ne555');
    const bad = raw();
    item(bad.document.components, 0).part = 5;
    expect(parseRaw(bad)).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.components[0].part' },
    });
  });

  it('round-trips arbitrary wires and cuts', () => {
    const coord = fc.integer({ min: -5, max: 40 });
    const posArb = fc.record({ col: coord, row: coord });
    fc.assert(
      fc.property(
        fc.array(fc.record({ from: posArb, to: posArb, side: fc.constantFrom('top', 'bottom') })),
        fc.array(fc.record({ at: posArb, kind: fc.constantFrom('hole', 'gap') })),
        (wires, cuts) => {
          const doc: BoardDocument = {
            ...createEmptyDocument({
              cols: 30,
              rows: 30,
              type: 'stripboard',
              stripDirection: 'horizontal',
            }),
            wires: wires.map((w, i) => ({ id: `w${i}`, ...w })),
            cuts: cuts.map((c, i) => ({ id: `c${i}`, ...c })),
          };
          const result = parseFile(serializeFile(createFile(doc, meta)));
          expect(result.ok && result.file.document).toEqual(doc);
        },
      ),
    );
  });

  it('rejects text that is not JSON', () => {
    expect(parseFile('{ nope')).toEqual({ ok: false, error: { kind: 'invalid-json' } });
  });

  it('rejects other JSON files', () => {
    const notOurs = { ok: false, error: { kind: 'not-boardsketch' } };
    expect(parseRaw({ name: 'package' })).toEqual(notOurs);
    expect(parseRaw([1, 2])).toEqual(notOurs);
  });

  it('round-trips every board type', () => {
    for (const type of BOARD_TYPES) {
      const doc = { ...sampleDocument(), board: { ...sampleDocument().board, type } };
      const result = parseFile(serializeFile(createFile(doc, meta)));
      expect(result.ok && result.file.document.board).toEqual(doc.board);
    }
  });

  it('opens version 2 and 3 files unchanged', () => {
    for (const version of [2, 3]) {
      const result = parseRaw({ ...raw(), version });
      expect(result.ok && result.file.document).toEqual(sampleDocument());
    }
  });

  it('migrates version 1 files to stripboard', () => {
    const v1 = raw();
    const { type: _type, ...board } = v1.document.board;
    const result = parseRaw({ ...v1, version: 1, document: { ...v1.document, board } });
    expect(result.ok && result.file.version).toBe(FILE_VERSION);
    expect(result.ok && result.file.document).toEqual(sampleDocument());
  });

  it('rejects unknown board types and version 2 files without a type', () => {
    const v2 = raw();
    const invalid = { ok: false, error: { kind: 'invalid', path: 'document.board.type' } };
    const withType = (type: unknown) => ({
      ...v2,
      document: { ...v2.document, board: { ...v2.document.board, type } },
    });
    expect(parseRaw(withType('veroboard'))).toEqual(invalid);
    expect(parseRaw(withType(undefined))).toEqual(invalid);
  });

  it('rejects newer versions', () => {
    expect(parseRaw({ ...raw(), version: FILE_VERSION + 1 })).toEqual({
      ok: false,
      error: { kind: 'newer-version', version: FILE_VERSION + 1 },
    });
  });

  it('names the first invalid value', () => {
    const r = raw();
    r.document.board.cols = '20';
    expect(parseRaw(r)).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.board.cols' },
    });

    const r2 = raw();
    item(r2.document.components, 1).rotation = 45;
    expect(parseRaw(r2)).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.components[1].rotation' },
    });

    const r3 = raw();
    item(r3.document.cuts, 0).kind = 'saw';
    expect(parseRaw(r3)).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.cuts[0].kind' },
    });
  });

  it('rejects duplicate ids across all items', () => {
    const r = raw();
    item(r.document.wires, 0).id = 'u1';
    expect(parseRaw(r)).toEqual({
      ok: false,
      error: { kind: 'invalid', path: 'document.wires[0].id' },
    });
  });

  it('rejects files with more items or text than the limits allow', () => {
    const r = raw();
    const cut = item(r.document.cuts, 0);
    r.document.cuts = Array.from({ length: FILE_LIMITS.cuts + 1 }, (_, i) => ({
      ...cut,
      id: `cut-${i}`,
    }));
    expect(parseRaw(r)).toEqual({ ok: false, error: { kind: 'too-large' } });

    const r2 = raw();
    const ids = Array.from({ length: FILE_LIMITS.pinsPerComponent + 1 }, (_, i) => `${i}`);
    item(r2.document.components, 0).pins = ids.map((id, col) => ({ id, offset: { col, row: 0 } }));
    expect(parseRaw(r2)).toEqual({ ok: false, error: { kind: 'too-large' } });

    const padded = `${JSON.stringify(raw())}${' '.repeat(FILE_LIMITS.text)}`;
    expect(parseFile(padded)).toEqual({ ok: false, error: { kind: 'too-large' } });
  });

  it('rejects boards that are too large or coordinates that are fractional', () => {
    const r = raw();
    r.document.board.rows = 10_000;
    expect(parseRaw(r).ok).toBe(false);
    const r2 = raw();
    (item(r2.document.wires, 0).from as { col: number }).col = 1.5;
    expect(parseRaw(r2).ok).toBe(false);
  });

  it('drops unknown fields and tolerates broken metadata', () => {
    const r = raw();
    r.extra = true;
    r.meta = 'whatever';
    item(r.document.components, 0).colour = 'red';
    const result = parseRaw(r);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.document).toEqual(sampleDocument());
      expect(result.file.meta).toEqual({ created: '', modified: '', generator: '' });
      expect('extra' in result.file).toBe(false);
    }
  });

  it('keeps components with unknown footprints', () => {
    const r = raw();
    item(r.document.components, 0).footprint = 'from-the-future';
    const result = parseRaw(r);
    expect(result.ok && result.file.document.components[0]?.footprint).toBe('from-the-future');
  });
});
