import { describe, expect, it } from 'vitest';
import { addComponent, createComponent } from '../edit/actions';
import {
  builtinLibrary,
  capacitorElectrolytic,
  dip,
  pinHeader,
  resistorAxial,
} from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef, ParamValues } from '../model/footprint';
import { buildBom, DIP_SOCKET, toCsv } from './bom';

const empty = createEmptyDocument({
  cols: 20,
  rows: 10,
  type: 'stripboard',
  stripDirection: 'horizontal',
});

function part(
  doc: BoardDocument,
  def: FootprintDef,
  designator: string,
  value?: string,
  params?: ParamValues,
): BoardDocument {
  return addComponent(
    doc,
    createComponent(doc, def, {
      id: designator,
      position: { col: 0, row: 0 },
      designator,
      ...(value === undefined ? {} : { value }),
      ...(params === undefined ? {} : { params }),
    }),
  );
}

/** Compact, reviewable view of the lines: "2× resistor-axial 4k7 [R1,R3]". */
const summary = (doc: BoardDocument, icSockets = false) =>
  buildBom(doc, builtinLibrary, { icSockets }).lines.map(
    (l) => `${l.quantity}× ${l.footprint} ${l.value} [${l.designators.join(',')}]`,
  );

describe('buildBom', () => {
  it('merges equal parts and keeps different ones apart', () => {
    let doc = part(empty, resistorAxial, 'R1', '4k7');
    doc = part(doc, resistorAxial, 'R10', '4.7k');
    doc = part(doc, resistorAxial, 'R2', '4,7 kΩ');
    doc = part(doc, resistorAxial, 'R3', '220');
    doc = part(doc, resistorAxial, 'R4', '4k7', { power: 0.5 });
    expect(summary(doc)).toEqual([
      '1× resistor-axial 220 [R3]',
      '3× resistor-axial 4k7 [R1,R2,R10]',
      '1× resistor-axial 4k7 [R4]',
    ]);
  });

  it('ignores the lead spacing of axial parts but not of radial ones', () => {
    let doc = part(empty, resistorAxial, 'R1', '1k', { pitch: 4 });
    doc = part(doc, resistorAxial, 'R2', '1k', { pitch: 7 });
    doc = part(doc, capacitorElectrolytic, 'C1', '100µ', { pitch: 2 });
    doc = part(doc, capacitorElectrolytic, 'C2', '100µ', { pitch: 3 });
    expect(summary(doc)).toEqual([
      '1× capacitor-electrolytic 100µ [C1]',
      '1× capacitor-electrolytic 100µ [C2]',
      '2× resistor-axial 1k [R1,R2]',
    ]);
    const r = buildBom(doc, builtinLibrary).lines.find((l) => l.footprint === 'resistor-axial');
    expect(r?.params.map((p) => p.key)).toEqual(['power', 'bands']);
  });

  it('sorts by category, then numerically by resistance', () => {
    let doc = part(empty, dip, 'U1', 'NE555');
    doc = part(doc, resistorAxial, 'R1', '1M');
    doc = part(doc, resistorAxial, 'R2', '100');
    doc = part(doc, pinHeader, 'J1');
    expect(summary(doc)).toEqual([
      '1× resistor-axial 100 [R2]',
      '1× resistor-axial 1M [R1]',
      '1× dip NE555 [U1]',
      '1× pin-header  [J1]',
    ]);
  });

  it('adds IC sockets on request, grouped by pin count', () => {
    let doc = part(empty, dip, 'U1', 'NE555');
    doc = part(doc, dip, 'U2', 'LM358');
    doc = part(doc, dip, 'U3', 'CD4017', { pins: 16 });
    expect(summary(doc, true).filter((l) => l.includes(DIP_SOCKET))).toEqual([
      `2× ${DIP_SOCKET}  [U1,U2]`,
      `1× ${DIP_SOCKET}  [U3]`,
    ]);
    expect(summary(doc).some((l) => l.includes(DIP_SOCKET))).toBe(false);
  });

  it('reports parts without a value, except those that need none', () => {
    let doc = part(empty, resistorAxial, 'R1');
    doc = part(doc, pinHeader, 'J1');
    doc = part(doc, resistorAxial, 'R2', '  ');
    expect(buildBom(doc, builtinLibrary).missingValues).toEqual(['R1', 'R2']);
  });

  it('measures wire and board', () => {
    const doc: BoardDocument = {
      ...empty,
      wires: [
        { id: 'a', from: { col: 0, row: 0 }, to: { col: 4, row: 0 }, side: 'top' },
        { id: 'b', from: { col: 0, row: 0 }, to: { col: 0, row: 2 }, side: 'top' },
        { id: 'c', from: { col: 0, row: 0 }, to: { col: 1, row: 0 }, side: 'bottom' },
      ],
    };
    const bom = buildBom(doc, builtinLibrary);
    expect(bom.topWires).toEqual({ count: 2, lengthMm: Math.round(6 * 2.54 + 20) });
    expect(bom.bottomWires).toEqual({ count: 1, lengthMm: Math.round(2.54 + 10) });
    expect(bom.board).toEqual({
      type: 'stripboard',
      cols: 20,
      rows: 10,
      widthMm: 50.8,
      heightMm: 25.4,
    });
  });

  it('keeps unknown footprints with all their parameters', () => {
    const doc = part(empty, resistorAxial, 'X1', 'foo');
    const odd: BoardDocument = {
      ...doc,
      components: doc.components.map((c) => ({ ...c, footprint: 'future-part' })),
    };
    const [line] = buildBom(odd, builtinLibrary).lines;
    expect(line?.category).toBeUndefined();
    expect(line?.params.map((p) => p.key)).toEqual(['pitch', 'power', 'bands']);
  });
});

describe('toCsv', () => {
  it('quotes where needed and defuses formulas', () => {
    const csv = toCsv(
      ['Qty', 'Part', 'Value', 'Details', 'Refs'],
      [
        { quantity: 2, part: 'Resistor', value: '4k7', details: '1/4 W; 4', designators: 'R1, R2' },
        { quantity: 1, part: 'Say "hi"', value: '=1+1', details: '', designators: 'X1' },
      ],
    );
    expect(csv).toBe(
      'Qty;Part;Value;Details;Refs\r\n' +
        '2;Resistor;4k7;"1/4 W; 4";R1, R2\r\n' +
        `1;"Say ""hi""";'=1+1;;X1\r\n`,
    );
  });

  it('can use commas', () => {
    expect(toCsv(['a', 'b', 'c', 'd', 'e'], [], ',')).toBe('a,b,c,d,e\r\n');
  });
});
