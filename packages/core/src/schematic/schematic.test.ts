import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { addComponent, addWire, createComponent, toggleCut } from '../edit/actions';
import {
  BUILTIN_FOOTPRINTS,
  builtinLibrary,
  capacitorCeramic,
  capacitorElectrolytic,
  dip,
  led,
  ntc,
  pinHeader,
  resistorAxial,
  to92,
  to220,
} from '../library/builtin';
import { BUILTIN_PARTS, NO_PART, partsFor, resolvePart } from '../library/parts';
import { type BoardDocument, type ComponentInstance, createEmptyDocument } from '../model/document';
import type { FootprintDef, ParamValues } from '../model/footprint';
import type { GridPos, Rotation } from '../model/grid';
import { spiceValue, toKicadNetlist, toSpiceNetlist } from './export';
import { labelRect, layoutSchematic, type SchematicLayout, schematicConnectivity } from './layout';
import { extractNetlist } from './netlist';
import { symbolFor } from './symbols';

const pos = (col: number, row: number): GridPos => ({ col, row });

function instance(
  def: FootprintDef,
  extra: Partial<ComponentInstance> = {},
  params: ParamValues = {},
) {
  const doc = createEmptyDocument({
    cols: 10,
    rows: 10,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  return { ...createComponent(doc, def, { id: 'x', position: pos(1, 1), params }), ...extra };
}

/**
 * Small circuit on horizontal strips: J1 brings 5V (row 0) and GND (row 6),
 * R1 and the LED D1 hang between them, the transistor Q1 switches the LED.
 */
function sampleBoard(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 20,
    rows: 8,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  const part = (
    def: FootprintDef,
    id: string,
    at: GridPos,
    value?: string,
    params: ParamValues = {},
  ) => {
    doc = addComponent(
      doc,
      createComponent(doc, def, { id, position: at, params, ...(value ? { value } : {}) }),
    );
  };
  part(pinHeader, 'j1', pos(0, 0), undefined, { pins: 2 }); // J1.1 row 0, J1.2 row 1
  doc = addWire(doc, { id: 'w-gnd', from: pos(1, 1), to: pos(1, 6), side: 'top' });
  part(resistorAxial, 'r1', pos(4, 0), '1k', { pitch: 3 }); // row 0 → row 3
  part(led, 'd1', pos(6, 3), 'red'); // A row 3, K row 4
  part(to92, 'q1', pos(8, 4), 'BC547B'); // C row 4, B row 5, E row 6
  part(resistorAxial, 'r2', pos(10, 0), '10k', { pitch: 5 }); // row 0 → row 5
  part(capacitorElectrolytic, 'c1', pos(14, 2), '100µ', { pitch: 4 }); // + row 2, − row 6
  doc = addWire(doc, { id: 'w-c1', from: pos(13, 0), to: pos(13, 2), side: 'bottom' });
  return doc;
}

/**
 * LM393 thermostat from a user report: R2.2 and C1.1 face each other, and
 * the labels at the two J2 pins (both VCC) crowd each other; labels used to
 * be drawn on top of each other there.
 */
function facingLabelsBoard(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 13,
    rows: 5,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  const parts: [FootprintDef, string, number, number, Rotation, ParamValues, string?][] = [
    [dip, 'u1', 9, 1, 0, { pins: 8, rowSpacing: 3 }, 'LM393'],
    [resistorAxial, 'r1', 3, 3, 0, { pitch: 1 }, '27k'],
    [resistorAxial, 'r2', 3, 0, 0, { pitch: 2 }, '100k'],
    [resistorAxial, 'r3', 4, 2, 0, { pitch: 2 }, '100k'],
    [resistorAxial, 'r4', 5, 1, 0, { pitch: 2 }, '330k'],
    [resistorAxial, 'r5', 4, 0, 0, { pitch: 1 }, '10k'],
    [ntc, 'rt1', 8, 3, 180, { pitch: 3 }, '10k'],
    [capacitorCeramic, 'c1', 2, 0, 0, { pitch: 4 }, '100n'],
    [capacitorCeramic, 'c2', 6, 2, 0, { pitch: 2 }, '100n'],
    [capacitorCeramic, 'c3', 7, 3, 0, { pitch: 1 }, '100n'],
    [to220, 'q1', 0, 2, 0, {}, 'IRLZ44N'],
    [pinHeader, 'j1', 1, 3, 0, { pins: 2 }],
    [pinHeader, 'j2', 1, 0, 90, { pins: 2 }],
  ];
  for (const [def, id, col, row, rotation, params, value] of parts) {
    doc = addComponent(
      doc,
      createComponent(doc, def, {
        id,
        position: pos(col, row),
        rotation,
        params,
        ...(value ? { value } : {}),
      }),
    );
  }
  const wires: [number, number, number, number][] = [
    [11, 0, 11, 1],
    [11, 3, 11, 4],
    [1, 1, 1, 2],
  ];
  wires.forEach(([a, b, c, d], i) => {
    doc = addWire(doc, { id: `w${i}`, from: pos(a, b), to: pos(c, d), side: 'top' });
  });
  const gaps: [number, number][] = [
    [10, 1],
    [10, 2],
    [10, 3],
    [1, 3],
    [1, 2],
  ];
  gaps.forEach(([col, row], i) => {
    doc = toggleCut(doc, { id: `x${i}`, kind: 'gap', at: pos(col, row) });
  });
  return doc;
}

function layoutOf(doc: BoardDocument): SchematicLayout {
  return layoutSchematic(doc, derive(doc, builtinLibrary));
}

/** The drawing connects exactly the pins of each net, and nothing else. */
function expectFaithful(layout: SchematicLayout) {
  const groups = schematicConnectivity(layout);
  const group = (n: { componentId: string; pinId: string }) =>
    groups.get(`${n.componentId}\u0000${n.pinId}`);
  const seen = new Set<string | undefined>();
  for (const net of layout.netlist.nets) {
    const ids = new Set(net.nodes.map(group));
    expect(ids.size, `net ${net.name} is split`).toBe(1);
    const [id] = ids;
    expect(seen.has(id), `net ${net.name} is merged with another`).toBe(false);
    seen.add(id);
  }
  for (const n of layout.netlist.unconnected) {
    const id = group(n);
    expect([...groups.values()].filter((g) => g === id)).toHaveLength(1);
  }
}

describe('parts', () => {
  it('recognises parts from the value', () => {
    expect(resolvePart(instance(dip, { value: 'NE555P' })).part?.id).toBe('ne555');
    expect(resolvePart(instance(dip, { value: 'tl 072 cp' })).part?.id).toBe('lm358');
    expect(resolvePart(instance(dip, { value: 'LM393N' })).part?.id).toBe('lm393');
    expect(resolvePart(instance(dip, { value: 'lm2903p' })).part?.id).toBe('lm393');
    expect(resolvePart(instance(to92, { value: 'bc547b' })).part?.id).toBe('bc547');
    expect(resolvePart(instance(to92, { value: '2N3904' })).part?.id).toBe('2n3904');
    expect(resolvePart(instance(to220, { value: 'L7805CV' })).part?.id).toBe('7805');
    expect(resolvePart(instance(to92, { value: '78L05' })).part?.id).toBe('78l05');
  });

  it('only uses parts with a matching footprint and pin count', () => {
    expect(resolvePart(instance(dip, { value: 'NE555' }, { pins: 14 })).part).toBeUndefined();
    expect(resolvePart(instance(to92, { value: 'NE555' })).part).toBeUndefined();
    expect(resolvePart(instance(dip, { value: 'LM324' }, { pins: 14 })).part?.id).toBe('lm324');
  });

  it('prefers the chosen part and lets the user force the generic symbol', () => {
    const chosen = resolvePart(instance(to92, { value: 'BC547', part: '2n3904' }));
    expect(chosen).toMatchObject({ source: 'chosen', mismatch: false });
    expect(chosen.part?.id).toBe('2n3904');
    expect(resolvePart(instance(to92, { value: 'BC547', part: NO_PART })).part).toBeUndefined();
  });

  it('flags a chosen part that does not fit and falls back to the value', () => {
    const r = resolvePart(instance(to92, { value: 'BC547', part: 'ne555' }));
    expect(r.mismatch).toBe(true);
    expect(r.part?.id).toBe('bc547');
  });

  it('lists the parts that fit', () => {
    const ids = partsFor(instance(dip)).map((p) => p.id);
    expect(ids).toContain('ne555');
    expect(ids).not.toContain('lm324');
  });

  it('describes every footprint pin exactly once', () => {
    for (const part of BUILTIN_PARTS) {
      const def = builtinLibrary.get(part.footprint);
      expect(def, part.id).toBeDefined();
      const pins = def?.build({ ...defaultsOf(def), ...part.params }).pins ?? [];
      expect(part.pins.map((p) => p.id).sort(), part.id).toEqual(pins.map((p) => p.id).sort());
      // Names repeat only for pins connected inside the part (GND on both rows of a module).
      const internal = new Map(pins.map((p) => [p.id, p.internal]));
      const names = new Set(part.pins.map((p) => internal.get(p.id) ?? p.name));
      expect(names.size, part.id).toBe(part.pins.length - countLinked(pins));
    }
  });

  it('has unique ids', () => {
    expect(new Set(BUILTIN_PARTS.map((p) => p.id)).size).toBe(BUILTIN_PARTS.length);
  });
});

/** How many pins share an internal group with an earlier pin. */
function countLinked(pins: readonly { readonly internal?: string }[]): number {
  const groups = pins.flatMap((p) => (p.internal ? [p.internal] : []));
  return groups.length - new Set(groups).size;
}

function defaultsOf(def: FootprintDef): ParamValues {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

describe('symbols', () => {
  it('has a symbol with every pin for every footprint and part', () => {
    const components = [
      ...BUILTIN_FOOTPRINTS.map((def) => instance(def)),
      ...BUILTIN_PARTS.map((part) => {
        const def = builtinLibrary.get(part.footprint) as FootprintDef;
        return instance(def, { part: part.id }, part.params ?? {});
      }),
    ];
    for (const c of components) {
      const { symbol } = symbolFor(c);
      const label = `${c.footprint}/${c.part ?? ''}`;
      expect(symbol.pins.map((p) => p.id).sort(), label).toEqual(c.pins.map((p) => p.id).sort());
      for (const p of symbol.pins) {
        expect(Number.isInteger(p.at.x) && Number.isInteger(p.at.y), label).toBe(true);
      }
      expect(new Set(symbol.pins.map((p) => `${p.at.x},${p.at.y}`)).size, label).toBe(
        symbol.pins.length,
      );
    }
  });

  it('draws parts without a known pinout as generic boxes', () => {
    expect(symbolFor(instance(to92)).generic).toBe(true);
    expect(symbolFor(instance(dip)).generic).toBe(true);
    expect(symbolFor(instance(to92, { value: 'BC547' })).symbol.id).toBe('npn');
    expect(symbolFor(instance(resistorAxial)).symbol.id).toBe('resistor');
    expect(symbolFor(instance(pinHeader)).generic).toBe(false);
  });

  it('falls back to a generic box for unknown footprints', () => {
    const c = { ...instance(resistorAxial), footprint: 'from-the-future' };
    expect(symbolFor(c)).toMatchObject({ generic: true, symbol: { id: 'generic' } });
  });
});

describe('netlist', () => {
  it('extracts named nets from the board', () => {
    const doc = sampleBoard();
    const nl = extractNetlist(doc, derive(doc));
    const nets = Object.fromEntries(
      nl.nets.map((n) => [
        n.name,
        n.nodes.map(
          (x) => `${doc.components.find((c) => c.id === x.componentId)?.designator}.${x.pinId}`,
        ),
      ]),
    );
    // Without parts that name their pins, all nets are signal nets.
    expect(Object.values(nets)).toContainEqual(['C1.+', 'J1.1', 'R1.1', 'R2.1']);
    expect(Object.values(nets)).toContainEqual(['C1.-', 'J1.2', 'Q1.3']);
    expect(Object.values(nets)).toContainEqual(['D1.A', 'R1.2']);
    expect(Object.values(nets)).toContainEqual(['D1.K', 'Q1.1']);
    expect(Object.values(nets)).toContainEqual(['Q1.2', 'R2.2']);
    expect(nl.unconnected).toEqual([]);
    expect(nl.nets.every((n) => n.kind === 'signal')).toBe(true);
  });

  it('names power nets from part pins and reports split rails and shorts', () => {
    // Every hole isolated: only wires connect.
    const board = {
      cols: 20,
      rows: 10,
      type: 'stripboard' as const,
      stripDirection: 'horizontal' as const,
    };
    let doc = createEmptyDocument(board);
    for (let col = 0; col < board.cols; col++) {
      for (let row = 0; row < board.rows; row++) {
        doc = toggleCut(doc, { id: `g${col}-${row}`, kind: 'gap', at: pos(col, row) });
      }
    }
    doc = addComponent(
      doc,
      createComponent(doc, dip, { id: 'u1', position: pos(2, 2), value: 'NE555' }),
    );
    doc = addComponent(
      doc,
      createComponent(doc, dip, { id: 'u2', position: pos(10, 2), value: 'NE555' }),
    );
    const at = (id: string, pin: string) => {
      const c = doc.components.find((x) => x.id === id) as ComponentInstance;
      return resolvePins(c).find((p) => p.pinId === pin)?.pos as GridPos;
    };
    const wire = (id: string, a: GridPos, b: GridPos) => {
      doc = addWire(doc, { id, from: a, to: b, side: 'bottom' });
    };
    wire('gnd', at('u1', '1'), at('u2', '1'));
    let nl = extractNetlist(doc, derive(doc));
    expect(nl.nets.filter((n) => n.kind === 'gnd').map((n) => n.name)).toEqual(['GND']);
    expect(nl.unconnected.filter((n) => n.pinId === '8')).toHaveLength(2);

    // Each VCC pin connected to something, but not to each other: the rail is split.
    wire('v1', at('u1', '8'), at('u1', '4'));
    wire('v2', at('u2', '8'), at('u2', '4'));
    nl = extractNetlist(doc, derive(doc));
    expect(nl.nets.filter((n) => n.kind === 'supply').map((n) => n.name)).toEqual(['VCC', 'VCC_2']);
    expect(nl.warnings).toContainEqual({ kind: 'split-power-net', net: 'VCC' });
    expectFaithful(layoutOf(doc));

    // VCC shorted to GND.
    wire('short', at('u1', '8'), at('u1', '1'));
    nl = extractNetlist(doc, derive(doc));
    expect(nl.warnings.some((w) => w.kind === 'power-short')).toBe(true);
  });

  it('reports unconnected pins, generic symbols and pins off the board', () => {
    let doc = createEmptyDocument({
      cols: 6,
      rows: 4,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    doc = addComponent(doc, createComponent(doc, to92, { id: 'q', position: pos(0, 2) })); // pin 3 off board
    const nl = extractNetlist(doc, derive(doc));
    expect(nl.unconnected.map((n) => n.pinId)).toEqual(['1', '2', '3']);
    expect(nl.warnings.map((w) => w.kind)).toEqual([
      'generic-symbol',
      'unconnected-pin',
      'unconnected-pin',
      'unconnected-pin',
    ]);
  });
});

describe('exports', () => {
  it('converts values to SPICE notation', () => {
    expect(spiceValue('4k7')).toBe('4.7k');
    expect(spiceValue('4,7 kΩ')).toBe('4.7k');
    expect(spiceValue('10µ')).toBe('10u');
    expect(spiceValue('100nF')).toBe('100n');
    expect(spiceValue('1M')).toBe('1Meg');
    expect(spiceValue('2R2')).toBe('2.2');
    expect(spiceValue('470')).toBe('470');
    expect(spiceValue('red')).toBeUndefined();
  });

  it('writes a KiCad netlist with components and nets', () => {
    const doc = sampleBoard();
    const text = toKicadNetlist(extractNetlist(doc, derive(doc)), { title: 'Sample' });
    expect(text).toMatch(/^\(export \(version "E"\)/);
    expect(text).toContain('(comp (ref "Q1")');
    expect(text).toContain('(footprint "BoardSketch:to92")');
    expect(text).toContain('(node (ref "Q1") (pin "1") (pinfunction "C"))');
    expect(text.match(/\(net \(code/g)).toHaveLength(5);
    // Balanced parentheses.
    const depth = [...text].reduce((d, ch) => d + (ch === '(' ? 1 : ch === ')' ? -1 : 0), 0);
    expect(depth).toBe(0);
  });

  it('writes a SPICE netlist with ground as node 0', () => {
    let doc = createEmptyDocument({
      cols: 20,
      rows: 12,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    doc = addComponent(
      doc,
      createComponent(doc, dip, { id: 'u1', position: pos(2, 2), value: 'NE555' }),
    );
    doc = addComponent(
      doc,
      createComponent(doc, resistorAxial, {
        id: 'r1',
        position: pos(0, 2),
        value: '4k7',
        params: { pitch: 3 },
      }),
    );
    const text = toSpiceNetlist(extractNetlist(doc, derive(doc)), { title: 'Timer' });
    expect(text.startsWith('* Timer\n')).toBe(true);
    expect(text).toMatch(/^R1 0 N\d+ 4\.7k$/m);
    expect(text).toMatch(/^XU1 0 /m);
    expect(text).toContain('.include NE555.lib');
    expect(text.trimEnd().endsWith('.end')).toBe(true);
  });
});

describe('layout', () => {
  it('draws the sample board faithfully', () => {
    const layout = layoutOf(sampleBoard());
    expectFaithful(layout);
    expect(layout.symbols).toHaveLength(6);
    expect(layout.symbols.find((s) => s.componentId === 'q1')?.symbolId).toBe('npn');
  });

  it('moves labels that would cover each other', () => {
    const layout = layoutOf(facingLabelsBoard());
    expectFaithful(layout);
    const rects = layout.labels.map(labelRect);
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('connects signal nets by labels from the chosen pin count', () => {
    const doc = facingLabelsBoard();
    const signalLabels = (maxWiredPins: number) => {
      const layout = layoutSchematic(doc, derive(doc, builtinLibrary), { maxWiredPins });
      expectFaithful(layout);
      return layout.labels.filter((l) => l.kind === 'label');
    };
    expect(signalLabels(Number.POSITIVE_INFINITY)).toEqual([]);
    expect(new Set(signalLabels(1).map((l) => l.name))).toEqual(new Set(['N1', 'N2', 'N3', 'N4']));
  });

  it('marks unconnected pins', () => {
    let doc = createEmptyDocument({
      cols: 6,
      rows: 4,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    doc = addComponent(doc, createComponent(doc, led, { id: 'd', position: pos(0, 0) }));
    const layout = layoutOf(doc);
    expect(layout.noConnects).toHaveLength(2);
    expect(layout.wires).toEqual([]);
  });

  it('is deterministic', () => {
    const doc = sampleBoard();
    expect(layoutOf(doc)).toEqual(layoutOf(doc));
  });

  it('copes with an empty board', () => {
    const layout = layoutOf(
      createEmptyDocument({ cols: 5, rows: 5, type: 'stripboard', stripDirection: 'vertical' }),
    );
    expect(layout.symbols).toEqual([]);
    expect(layout.bounds.w).toBeGreaterThan(0);
  });
});

// --- Properties -----------------------------------------------------------

const VALUES = [
  '',
  '10k',
  'NE555',
  'LM358',
  'LM393',
  'BC547',
  '2N3904',
  'IRLZ44N',
  '7805',
  'DS18B20',
  '100µ',
];
const arbComponent = (cols: number, rows: number) =>
  fc.record({
    def: fc.constantFrom(...BUILTIN_FOOTPRINTS),
    col: fc.integer({ min: 0, max: cols - 1 }),
    row: fc.integer({ min: 0, max: rows - 1 }),
    rotation: fc.constantFrom<Rotation>(0, 90, 180, 270),
    value: fc.constantFrom(...VALUES),
  });

const arbBoardDoc = fc
  .record({
    cols: fc.integer({ min: 4, max: 24 }),
    rows: fc.integer({ min: 4, max: 16 }),
    type: fc.constant('stripboard' as const),
    stripDirection: fc.constantFrom('horizontal' as const, 'vertical' as const),
  })
  .chain((board) =>
    fc.record({
      board: fc.constant(board),
      parts: fc.array(arbComponent(board.cols, board.rows), { maxLength: 9 }),
      wires: fc.array(
        fc.tuple(
          fc.integer({ min: 0, max: board.cols - 1 }),
          fc.integer({ min: 0, max: board.rows - 1 }),
          fc.integer({ min: 0, max: board.cols - 1 }),
          fc.integer({ min: 0, max: board.rows - 1 }),
        ),
        { maxLength: 5 },
      ),
      cuts: fc.array(
        fc.tuple(
          fc.integer({ min: 0, max: board.cols - 1 }),
          fc.integer({ min: 0, max: board.rows - 1 }),
          fc.constantFrom('hole' as const, 'gap' as const),
        ),
        { maxLength: 12 },
      ),
    }),
  )
  .map(({ board, parts, wires, cuts }) => {
    let doc = createEmptyDocument(board);
    parts.forEach((p, i) => {
      doc = addComponent(
        doc,
        createComponent(doc, p.def, {
          id: `c${i}`,
          position: pos(p.col, p.row),
          rotation: p.rotation,
          ...(p.value ? { value: p.value } : {}),
        }),
      );
    });
    wires.forEach(([a, b, c, d], i) => {
      doc = addWire(doc, { id: `w${i}`, from: pos(a, b), to: pos(c, d), side: 'bottom' });
    });
    cuts.forEach(([a, b, kind], i) => {
      doc = toggleCut(doc, { id: `x${i}`, kind, at: pos(a, b) });
    });
    return doc;
  });

describe('layout – properties', () => {
  it('connects exactly the pins of each net', () => {
    fc.assert(
      fc.property(arbBoardDoc, (doc) => {
        expectFaithful(layoutOf(doc));
      }),
      { numRuns: 150 },
    );
  });

  it('keeps symbols apart and pins on the grid', () => {
    fc.assert(
      fc.property(arbBoardDoc, (doc) => {
        const { symbols } = layoutOf(doc);
        for (const [i, a] of symbols.entries()) {
          for (const p of a.pins) {
            expect(Number.isInteger(p.at.x) && Number.isInteger(p.at.y)).toBe(true);
          }
          for (const b of symbols.slice(i + 1)) {
            const apart =
              a.box.x + a.box.w <= b.box.x ||
              b.box.x + b.box.w <= a.box.x ||
              a.box.y + a.box.h <= b.box.y ||
              b.box.y + b.box.h <= a.box.y;
            expect(apart).toBe(true);
          }
        }
      }),
      { numRuns: 60 },
    );
  });
});
