import { describe, expect, it } from 'vitest';
import { buildBom } from '../bom/bom';
import { icCutPositions, oppositePins } from '../check/ic-cuts';
import { derive, netAt } from '../derive/derive';
import { addComponent, createComponent } from '../edit/actions';
import { createFile, parseFile, serializeFile } from '../file/format';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import { samePins } from '../model/footprint';
import type { GridPos } from '../model/grid';
import { arduinoNano, builtinLibrary, esp32DevKit, pushButton, to126 } from './builtin';
import { resolvePart } from './parts';

const pos = (col: number, row: number): GridPos => ({ col, row });
const empty = createEmptyDocument({
  cols: 12,
  rows: 8,
  type: 'stripboard',
  stripDirection: 'vertical',
});

function withButton(doc: BoardDocument = empty): BoardDocument {
  return addComponent(doc, createComponent(doc, pushButton, { id: 'sw', position: pos(2, 2) }));
}

describe('push button', () => {
  it('connects each pair of legs inside the button, but not the two pairs', () => {
    // Vertical strips: legs 1 (2,2) and 2 (5,2) are on different strips.
    const model = derive(withButton());
    expect(netAt(model, pos(2, 2))?.id).toBe(netAt(model, pos(5, 2))?.id);
    expect(netAt(model, pos(2, 4))?.id).toBe(netAt(model, pos(5, 4))?.id);
    // …and the strips under legs 1 and 3 are one strip: the pairs are shorted on this board.
    expect(netAt(model, pos(2, 2))?.id).toBe(netAt(model, pos(2, 4))?.id);
  });

  it('keeps the pairs apart across horizontal strips', () => {
    const board = {
      cols: 12,
      rows: 8,
      type: 'stripboard' as const,
      stripDirection: 'horizontal' as const,
    };
    const model = derive(withButton(createEmptyDocument(board)));
    expect(netAt(model, pos(2, 2))?.id).not.toBe(netAt(model, pos(2, 4))?.id);
    const pins = netAt(model, pos(2, 2))?.pins ?? [];
    expect(pins.map((p) => p.pinId).sort()).toEqual(['1', '2']);
  });

  it('keeps the internal connections when saved and loaded', () => {
    const file = createFile(withButton(), { created: '', modified: '', generator: 'test' });
    const loaded = parseFile(serializeFile(file));
    expect(loaded.ok && loaded.file.document.components[0]?.pins).toEqual(
      file.document.components[0]?.pins,
    );
  });

  it('treats a snapshot without internal connections as outdated', () => {
    const pins = pushButton.build({}).pins;
    const plain = pins.map(({ id, offset }) => ({ id, offset }));
    expect(samePins(pins, pins)).toBe(true);
    expect(samePins(plain, pins)).toBe(false);
  });
});

describe('TO-126', () => {
  it('recognises BD139 and BD140 with E-C-B pinout', () => {
    for (const [value, symbol] of [
      ['BD139', 'npn'],
      ['BD140', 'pnp'],
    ] as const) {
      const c = createComponent(empty, to126, { id: 'q', position: pos(1, 1), value });
      const { part } = resolvePart(c);
      expect(part?.symbol).toBe(symbol);
      expect(part?.pins.map((p) => p.name).join('')).toBe('ECB');
    }
  });
});

describe('modules', () => {
  const board = createEmptyDocument({
    cols: 20,
    rows: 24,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  const nano = createComponent(board, arduinoNano, { id: 'a1', position: pos(2, 2) });
  const withNano = addComponent(board, nano);

  it('connects the GND and RESET pins of each row inside the module', () => {
    const model = derive(withNano);
    // GND: pin 4 (2,5) and pin 29 (8,3); RESET: pin 3 (2,4) and pin 28 (8,4).
    expect(netAt(model, pos(2, 5))?.id).toBe(netAt(model, pos(8, 3))?.id);
    expect(netAt(model, pos(2, 4))?.id).toBe(netAt(model, pos(8, 4))?.id);
  });

  it('does not ask to cut the strip between the two RESET pins', () => {
    const pairs = oppositePins(nano).map(({ a, b }) => `${a.pinId}-${b.pinId}`);
    expect(pairs).toHaveLength(14);
    expect(pairs).not.toContain('3-28');
    expect(icCutPositions(withNano, nano)).toHaveLength(14);
  });

  it('uses its pinout without a value', () => {
    expect(resolvePart(nano)).toMatchObject({ part: { id: 'arduino-nano' }, source: 'footprint' });
    const esp = createComponent(board, esp32DevKit, { id: 'a2', position: pos(2, 2) });
    expect(resolvePart(esp)).toMatchObject({ part: { id: 'esp32-devkit' }, source: 'footprint' });
  });

  it('needs no value and no IC socket in the shopping list', () => {
    const bom = buildBom(withNano, builtinLibrary, { icSockets: true });
    expect(bom.lines.map((l) => l.footprint)).toEqual(['arduino-nano']);
    expect(bom.missingValues).toEqual([]);
  });
});
