import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { createComponent } from '../edit/actions';
import { dip, resistorAxial, to220 } from '../library/builtin';
import { BOARD_TYPES } from '../model/board';
import type { DerivedModel } from '../model/derived';
import {
  type Board,
  type BoardDocument,
  type ComponentInstance,
  createEmptyDocument,
} from '../model/document';
import type { FootprintDef } from '../model/footprint';
import { type GridPos, holeKey, type Rotation } from '../model/grid';
import { cutStripsUnderIcs } from './ic-cuts';
import {
  bridges,
  checkLayout,
  icsPossiblyRotated,
  pinsShortedToThemselves,
  redundantCuts,
  redundantWires,
} from './layout';

const H: Board = { cols: 20, rows: 12, type: 'stripboard', stripDirection: 'horizontal' };
const pos = (col: number, row: number): GridPos => ({ col, row });

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: GridPos,
  opts: { rotation?: Rotation; value?: string; params?: Record<string, number> } = {},
): BoardDocument {
  const c = createComponent(doc, def, { id, position: at, ...opts });
  return { ...doc, components: [...doc.components, c] };
}

const empty = createEmptyDocument(H);

describe('pinsShortedToThemselves', () => {
  it('flags a resistor lying along a strip', () => {
    const doc = place(empty, resistorAxial, 'r1', pos(8, 2), { rotation: 90 });
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([
      { kind: 'pin-shorted-to-itself', componentId: 'r1', pinIds: ['1', '2'] },
    ]);
  });

  it('accepts a resistor across strips', () => {
    const doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([]);
  });

  it('accepts a resistor along a strip with a cut in between', () => {
    const placed = place(empty, resistorAxial, 'r1', pos(8, 2), { rotation: 90 });
    const doc = { ...placed, cuts: [{ id: 'k', kind: 'gap' as const, at: pos(6, 2) }] };
    expect(pinsShortedToThemselves(doc, derive(doc))).toEqual([]);
  });
});

describe('icsPossiblyRotated', () => {
  it('flags a regulator whose GND shares a net with its output', () => {
    // Pins 1–3 in a column, each on its own strip.
    let doc = place(empty, to220, 'u1', pos(5, 2), { value: '7805' });
    // Wire GND (pin 2) to OUT (pin 3) by mistake.
    doc = { ...doc, wires: [{ id: 'w', from: pos(8, 3), to: pos(8, 4), side: 'top' }] };
    const hints = icsPossiblyRotated(doc, derive(doc));
    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatchObject({ kind: 'ic-possibly-rotated', componentId: 'u1' });
  });

  it('is quiet for a correctly wired regulator', () => {
    const doc = place(empty, to220, 'u1', pos(5, 2), { value: '7805' });
    expect(icsPossiblyRotated(doc, derive(doc))).toEqual([]);
  });

  it('flags a 555 whose GND pin sits on the supply rail of another IC', () => {
    let doc = place(empty, dip, 'u1', pos(2, 2), { value: 'NE555', params: { pins: 8 } });
    doc = place(doc, dip, 'u2', pos(10, 2), { value: 'NE555', params: { pins: 8 } });
    let n = 0;
    doc = cutStripsUnderIcs(doc, ['u1', 'u2'], () => `k${++n}`);
    // U1 pin 1 (GND, row 2 left) and U2 pin 8 (VCC, row 2 right) share strip 2.
    const hints = icsPossiblyRotated(doc, derive(doc));
    expect(hints.map((h) => h.componentId).sort()).toEqual(['u1', 'u2']);
  });
});

describe('redundantCuts', () => {
  it('flags a cut on an empty strip', () => {
    const doc: BoardDocument = { ...empty, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }] };
    expect(redundantCuts(doc, derive(doc))).toEqual([{ kind: 'redundant-cut', cutId: 'k' }]);
  });

  it('keeps a cut that separates two pins', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    doc = place(doc, resistorAxial, 'r2', pos(6, 2));
    doc = { ...doc, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 2) }] };
    expect(redundantCuts(doc, derive(doc))).toEqual([]);
  });

  it('flags the second of two cuts on the same section', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(2, 2));
    doc = place(doc, resistorAxial, 'r2', pos(8, 2));
    doc = {
      ...doc,
      cuts: [
        { id: 'a', kind: 'gap', at: pos(4, 2) },
        { id: 'b', kind: 'hole', at: pos(6, 2) },
      ],
    };
    // Each cut alone separates R1 from R2, so each is redundant given the other.
    expect(redundantCuts(doc, derive(doc)).map((h) => h.cutId)).toEqual(['a', 'b']);
  });
});

describe('redundantWires', () => {
  it('flags a wire along its own strip', () => {
    const doc: BoardDocument = {
      ...empty,
      wires: [{ id: 'w', from: pos(1, 1), to: pos(3, 1), side: 'top' }],
    };
    expect(redundantWires(doc)).toEqual([{ kind: 'redundant-wire', wireId: 'w' }]);
  });

  it('keeps a wire between strips', () => {
    const doc: BoardDocument = {
      ...empty,
      wires: [{ id: 'w', from: pos(1, 1), to: pos(1, 3), side: 'top' }],
    };
    expect(redundantWires(doc)).toEqual([]);
  });
});

describe('checkLayout', () => {
  it('lists warnings before infos', () => {
    let doc = place(empty, resistorAxial, 'r1', pos(8, 8), { rotation: 90 });
    doc = { ...doc, cuts: [{ id: 'k', kind: 'gap', at: pos(4, 5) }] };
    expect(checkLayout(doc).map((h) => h.kind)).toEqual(['pin-shorted-to-itself', 'redundant-cut']);
  });

  it('does not double-report an IC with shorted rows as rotated', () => {
    const doc = place(empty, dip, 'u1', pos(2, 2), { value: 'NE555', params: { pins: 8 } });
    const kinds = checkLayout(doc).map((h) => h.kind);
    expect(kinds).toContain('ic-rows-shorted');
    expect(kinds).not.toContain('ic-possibly-rotated');
  });
});

describe('bridges', () => {
  it('finds the edges whose removal disconnects the graph', () => {
    // Triangle 0-1-2 with a tail 2-3 and a parallel pair 3-4.
    const edges = [[0, 1], [1, 2], [2, 0], [2, 3], [3, 4], [4, 3], undefined] as const;
    expect([...bridges(5, edges)]).toEqual([3]);
  });

  it('never reports a self-loop', () => {
    const loop = [0, 0] as const;
    const link = [0, 1] as const;
    expect([...bridges(2, [loop, link])]).toEqual([1]);
  });
});

// --- Properties: the fast checks agree with the definition ----------------

/** Partition of the pins into nets: equal strings mean the same pins are connected. */
function pinPartition(model: DerivedModel): string {
  return model.nets
    .filter((n) => n.pins.length > 0)
    .map((n) =>
      n.pins
        .map((p) => `${p.componentId}/${p.pinId}`)
        .sort()
        .join('|'),
    )
    .sort()
    .join('\n');
}

/** Definition: removing the cut leaves the pin partition unchanged. */
const isRedundantCut = (doc: BoardDocument, index: number) =>
  pinPartition(derive({ ...doc, cuts: doc.cuts.filter((_, i) => i !== index) })) ===
  pinPartition(derive(doc));

/** Definition: without the wire, its ends are still on the same net. */
function isRedundantWire(doc: BoardDocument, index: number) {
  const wire = doc.wires[index];
  if (!wire) {
    return false;
  }
  const without = derive({ ...doc, wires: doc.wires.filter((_, i) => i !== index) });
  const a = without.netOfHole.get(holeKey(wire.from));
  return a !== undefined && a === without.netOfHole.get(holeKey(wire.to));
}

const arbBoard = fc.record({
  cols: fc.integer({ min: 1, max: 7 }),
  rows: fc.integer({ min: 1, max: 7 }),
  type: fc.constantFrom(...BOARD_TYPES),
  stripDirection: fc.constantFrom('horizontal' as const, 'vertical' as const),
});
// Positions may lie just off the board, as in damaged or hand-edited files.
const arbPos = (b: Board) =>
  fc.record({
    col: fc.integer({ min: -1, max: b.cols }),
    row: fc.integer({ min: -1, max: b.rows }),
  });
const probe = (id: string, at: GridPos): ComponentInstance => ({
  id,
  footprint: 'probe',
  params: {},
  pins: [{ id: '1', offset: { col: 0, row: 0 } }],
  position: at,
  rotation: 0,
  designator: id,
});
const probes = (ps: GridPos[]) => ps.map((at, i) => probe(`p${i}`, at));
/** Two pins connected inside the part, like one side of a push button. */
const pair = (id: string, a: GridPos, b: GridPos): ComponentInstance => ({
  ...probe(id, a),
  pins: [
    { id: '1', offset: { col: 0, row: 0 }, internal: 'x' },
    { id: '2', offset: { col: b.col - a.col, row: b.row - a.row }, internal: 'x' },
  ],
});
const arbCut = (b: Board) =>
  fc.record({ kind: fc.constantFrom('hole' as const, 'gap' as const), at: arbPos(b) });
const arbWire = (b: Board) =>
  fc.record({
    from: arbPos(b),
    to: arbPos(b),
    side: fc.constantFrom('top' as const, 'bottom' as const),
  });
const withIds = <T>(prefix: string, items: T[]) =>
  items.map((item, i) => ({ ...item, id: `${prefix}${i}` }));
const arbDoc = arbBoard.chain((board) =>
  fc.record({
    board: fc.constant(board),
    components: fc
      .record({
        probes: fc.array(arbPos(board), { maxLength: 5 }),
        pairs: fc.array(fc.tuple(arbPos(board), arbPos(board)), { maxLength: 2 }),
      })
      .map(({ probes: ps, pairs }) => [
        ...probes(ps),
        ...pairs.map(([a, b], i) => pair(`q${i}`, a, b)),
      ]),
    cuts: fc.array(arbCut(board), { maxLength: 10 }).map((cs) => withIds('c', cs)),
    wires: fc.array(arbWire(board), { maxLength: 6 }).map((ws) => withIds('w', ws)),
  }),
);

describe('layout checks – properties', () => {
  it('redundantCuts matches removing each cut and deriving again', () => {
    fc.assert(
      fc.property(arbDoc, (doc: BoardDocument) => {
        const flagged = new Set(redundantCuts(doc, derive(doc)).map((h) => h.cutId));
        const pinHoles = new Set(
          doc.components.flatMap((c) => resolvePins(c).map((p) => holeKey(p.pos))),
        );
        doc.cuts.forEach((cut, i) => {
          const underPin = cut.kind === 'hole' && pinHoles.has(holeKey(cut.at));
          expect(flagged.has(cut.id)).toBe(!underPin && isRedundantCut(doc, i));
        });
      }),
      { numRuns: 500 },
    );
  });

  it('redundantWires matches removing each wire and deriving again', () => {
    fc.assert(
      fc.property(arbDoc, (doc: BoardDocument) => {
        const flagged = new Set(redundantWires(doc).map((h) => h.wireId));
        doc.wires.forEach((wire, i) => {
          expect(flagged.has(wire.id)).toBe(isRedundantWire(doc, i));
        });
      }),
      { numRuns: 500 },
    );
  });
});
