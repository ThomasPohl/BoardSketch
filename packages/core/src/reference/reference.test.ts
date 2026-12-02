import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { addComponent, createComponent } from '../edit/actions';
import { createFile, parseFile, serializeFile } from '../file/format';
import { diodeAxial, resistorAxial } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import type { GridPos } from '../model/grid';
import type { ReferenceNetlist } from '../model/reference';
import { toKicadNetlist } from '../schematic/export';
import { extractNetlist } from '../schematic/netlist';
import { compareWithReference, isCheckClean, matchPin, sameValue } from './compare';
import { setReference } from './document';
import { parseKicadNetlist } from './kicad';

const pos = (col: number, row: number): GridPos => ({ col, row });

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: GridPos,
  designator: string,
  value?: string,
) {
  const opts = { id, position: at, designator, ...(value === undefined ? {} : { value }) };
  return addComponent(doc, createComponent(doc, def, opts));
}

/** R1 and R2 in series on strip 5, D1 from strip 5 to strip 9. Strips are horizontal. */
function board(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 20,
    rows: 12,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  doc = place(doc, resistorAxial, 'r1', pos(2, 1), 'R1', '4k7'); // pins at rows 1 and 5
  doc = place(doc, resistorAxial, 'r2', pos(6, 5), 'R2', '10k'); // rows 5 and 9
  return doc;
}

const KICAD = `(export (version "E")
  (design (source "amp.kicad_sch") (tool "Eeschema 8.0"))
  (components
    (comp (ref "R1") (value "4.7k") (footprint "Resistor_THT:R_Axial"))
    (comp (ref "R2") (value "10k"))
    (comp (ref "C1") (value "100n")))
  (nets
    (net (code "1") (name "IN") (node (ref "R1") (pin "1")))
    (net (code "2") (name "MID") (node (ref "R1") (pin "2")) (node (ref "R2") (pin "1")))
    (net (code "3") (name "/OUT") (node (ref "R2") (pin "2") (pinfunction "~")))))
`;

function reference(): ReferenceNetlist {
  const r = parseKicadNetlist(KICAD);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.netlist;
}

describe('parseKicadNetlist', () => {
  it('reads components and nets', () => {
    const ref = reference();
    expect(ref.source).toBe('amp.kicad_sch');
    expect(ref.components).toEqual([
      { ref: 'R1', value: '4.7k', footprint: 'Resistor_THT:R_Axial' },
      { ref: 'R2', value: '10k' },
      { ref: 'C1', value: '100n' },
    ]);
    expect(ref.nets.map((n) => n.name)).toEqual(['IN', 'MID', '/OUT']);
    expect(ref.nets[2]?.nodes).toEqual([{ ref: 'R2', pin: '2', pinfunction: '~' }]);
  });

  it('reads its own KiCad export', () => {
    const doc = board();
    const text = toKicadNetlist(extractNetlist(doc, derive(doc)), { title: 'x' });
    const r = parseKicadNetlist(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.netlist.components.map((c) => c.ref)).toEqual(['R1', 'R2']);
      expect(compareWithReference(doc, derive(doc), r.netlist).opens).toEqual([]);
    }
  });

  it('rejects other files', () => {
    expect(parseKicadNetlist('(kicad_pcb)')).toEqual({ ok: false, error: 'not-netlist' });
    expect(parseKicadNetlist('(export (nets')).toEqual({ ok: false, error: 'syntax' });
    expect(parseKicadNetlist('{"json": true}')).toEqual({ ok: false, error: 'syntax' });
  });
});

describe('compareWithReference', () => {
  it('reports a matching board as clean, apart from missing parts', () => {
    const doc = board();
    const check = compareWithReference(doc, derive(doc), reference());
    expect(check.missing).toEqual(['C1']);
    expect(check.extra).toEqual([]);
    expect(check.valueMismatches).toEqual([]);
    expect(check.shorts).toEqual([]);
    expect(check.opens).toEqual([]);
    expect(isCheckClean(check)).toBe(false);
  });

  it('finds extra parts and wrong values', () => {
    let doc = board();
    doc = place(doc, resistorAxial, 'r3', pos(12, 2), 'R3', '1k');
    const components = doc.components.map((c) => (c.id === 'r2' ? { ...c, value: '22k' } : c));
    doc = { ...doc, components };
    const check = compareWithReference(doc, derive(doc), reference());
    expect(check.extra).toEqual(['r3']);
    expect(check.valueMismatches).toEqual([{ componentId: 'r2', expected: '10k', actual: '22k' }]);
  });

  it('finds a short between two reference nets', () => {
    let doc = board();
    // Bridge strip 1 (IN) and strip 5 (MID).
    doc = { ...doc, wires: [{ id: 'w', from: pos(15, 1), to: pos(15, 5), side: 'top' }] };
    const check = compareWithReference(doc, derive(doc), reference());
    expect(check.shorts).toHaveLength(1);
    expect(check.shorts[0]?.nets).toEqual(['IN', 'MID']);
  });

  it('finds an open net and suggests the airwire', () => {
    let doc = board();
    // Cut strip 5 between R1 (col 2) and R2 (col 6).
    doc = { ...doc, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }] };
    const check = compareWithReference(doc, derive(doc), reference());
    expect(check.opens).toEqual([
      {
        net: 'MID',
        groups: [[{ componentId: 'r1', pinId: '2' }], [{ componentId: 'r2', pinId: '1' }]],
      },
    ]);
    expect(check.airwires).toEqual([{ net: 'MID', from: pos(2, 5), to: pos(6, 5) }]);
  });
});

describe('pins and values', () => {
  it('maps KiCad diode numbering to A/K', () => {
    const empty = createEmptyDocument({
      cols: 5,
      rows: 5,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    const d = createComponent(empty, diodeAxial, { id: 'd', position: pos(0, 0) });
    expect(matchPin(d, { ref: 'D1', pin: '1' })).toBe('K');
    expect(matchPin(d, { ref: 'D1', pin: '2' })).toBe('A');
    expect(matchPin(d, { ref: 'D1', pin: '9', pinfunction: 'A' })).toBe('A');
    expect(matchPin(d, { ref: 'D1', pin: '3' })).toBeUndefined();
  });

  it('treats equivalent resistor notations as equal', () => {
    expect(sameValue('4k7', '4.7k', 'resistor-axial')).toBe(true);
    expect(sameValue('4K7 Ω', '4700', 'resistor-axial')).toBe(true);
    expect(sameValue('100n', '100nF', 'capacitor-ceramic')).toBe(true);
    expect(sameValue('100n', '10n', 'capacitor-ceramic')).toBe(false);
    expect(sameValue('10µ', '10u', 'capacitor-electrolytic')).toBe(true);
  });
});

describe('storing the reference', () => {
  it('survives saving and loading', () => {
    const doc = setReference(board(), reference());
    const file = createFile(doc, { created: '', modified: '', generator: 'test' });
    const parsed = parseFile(serializeFile(file));
    expect(parsed.ok && parsed.file.document.reference).toEqual(reference());
  });

  it('can be removed again', () => {
    const doc = board();
    const withRef = setReference(doc, reference());
    expect(setReference(withRef, undefined)).toEqual(doc);
    expect(setReference(doc, undefined)).toBe(doc);
  });
});
