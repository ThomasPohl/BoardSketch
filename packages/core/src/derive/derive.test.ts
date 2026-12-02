import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BOARD_TYPES, boardStrips, stripHoles } from '../model/board';
import type { Board, BoardDocument, ComponentInstance, Cut, Wire } from '../model/document';
import { createEmptyDocument } from '../model/document';
import { createLibrary, type FootprintDef, type PinDef } from '../model/footprint';
import { type GridPos, holeKey } from '../model/grid';
import { derive, netAt } from './derive';

const H: Board = { cols: 5, rows: 3, type: 'stripboard', stripDirection: 'horizontal' };
const V: Board = { cols: 5, rows: 3, type: 'stripboard', stripDirection: 'vertical' };

const pos = (col: number, row: number): GridPos => ({ col, row });

function doc(board: Board, parts: Partial<Omit<BoardDocument, 'board'>> = {}): BoardDocument {
  return { ...createEmptyDocument(board), ...parts };
}

function twoPin(id: string, at: GridPos, span = 2, rotation: 0 | 90 | 180 | 270 = 0) {
  return {
    id,
    footprint: 'two-pin',
    params: { span },
    pins: [
      { id: '1', offset: pos(0, 0) },
      { id: '2', offset: pos(span, 0) },
    ],
    position: at,
    rotation,
    designator: id,
  } satisfies ComponentInstance;
}

function sameNet(d: BoardDocument, a: GridPos, b: GridPos): boolean {
  const m = derive(d);
  return netAt(m, a)?.id === netAt(m, b)?.id;
}

describe('derive – strips', () => {
  it('connects each horizontal strip into one net', () => {
    const m = derive(doc(H));
    expect(m.nets).toHaveLength(3);
    expect(m.nets.every((n) => n.holes.length === 5)).toBe(true);
    expect(sameNet(doc(H), pos(0, 1), pos(4, 1))).toBe(true);
    expect(sameNet(doc(H), pos(0, 0), pos(0, 1))).toBe(false);
  });

  it('connects each vertical strip into one net', () => {
    const m = derive(doc(V));
    expect(m.nets).toHaveLength(5);
    expect(sameNet(doc(V), pos(2, 0), pos(2, 2))).toBe(true);
    expect(sameNet(doc(V), pos(1, 0), pos(2, 0))).toBe(false);
  });

  it('assigns every hole to exactly one net', () => {
    const m = derive(doc(H));
    const all = m.nets.flatMap((n) => n.holes.map(holeKey));
    expect(new Set(all).size).toBe(15);
    expect(all).toHaveLength(15);
    expect(m.netOfHole.size).toBe(15);
  });
});

describe('derive – cuts', () => {
  it('splits a strip at a gap cut', () => {
    const cuts: Cut[] = [{ id: 'c', kind: 'gap', at: pos(1, 0) }];
    const d = doc(H, { cuts });
    expect(sameNet(d, pos(0, 0), pos(1, 0))).toBe(true);
    expect(sameNet(d, pos(1, 0), pos(2, 0))).toBe(false);
    expect(sameNet(d, pos(2, 0), pos(4, 0))).toBe(true);
    expect(derive(d).nets).toHaveLength(4);
  });

  it('isolates a drilled hole and splits the strip there', () => {
    const cuts: Cut[] = [{ id: 'c', kind: 'hole', at: pos(2, 0) }];
    const d = doc(H, { cuts });
    const m = derive(d);
    expect(netAt(m, pos(2, 0))?.holes).toHaveLength(1);
    expect(sameNet(d, pos(1, 0), pos(3, 0))).toBe(false);
    expect(m.nets).toHaveLength(5);
  });

  it('respects strip direction for gap cuts', () => {
    const cuts: Cut[] = [{ id: 'c', kind: 'gap', at: pos(2, 0) }];
    const d = doc(V, { cuts });
    expect(sameNet(d, pos(2, 0), pos(2, 1))).toBe(false);
    expect(sameNet(d, pos(2, 1), pos(2, 2))).toBe(true);
  });

  it('ignores cuts outside the board', () => {
    const cuts: Cut[] = [{ id: 'c', kind: 'hole', at: pos(9, 9) }];
    expect(derive(doc(H, { cuts })).nets).toHaveLength(3);
  });
});

describe('derive – wires', () => {
  it('joins strips with a wire on either side', () => {
    for (const side of ['top', 'bottom'] as const) {
      const wires: Wire[] = [{ id: 'w', from: pos(1, 0), to: pos(1, 2), side }];
      const d = doc(H, { wires });
      const m = derive(d);
      expect(m.nets).toHaveLength(2);
      expect(sameNet(d, pos(4, 0), pos(0, 2))).toBe(true);
      expect(netAt(m, pos(0, 0))?.wires).toEqual(['w']);
    }
  });

  it('lets only top-side wires occupy holes', () => {
    const wire = (side: Wire['side']): Wire => ({ id: 'w', from: pos(0, 0), to: pos(0, 1), side });
    const top = derive(doc(H, { wires: [wire('top')] }));
    const bottom = derive(doc(H, { wires: [wire('bottom')] }));
    expect(top.occupancy.get('0,0')).toEqual([{ kind: 'wire', wireId: 'w', end: 'from' }]);
    expect(bottom.occupancy.size).toBe(0);
  });

  it('does not connect through a drilled hole', () => {
    const d = doc(H, {
      cuts: [{ id: 'c', kind: 'hole', at: pos(0, 0) }],
      wires: [{ id: 'w', from: pos(0, 0), to: pos(0, 1), side: 'top' }],
    });
    expect(sameNet(d, pos(0, 0), pos(0, 1))).toBe(false);
    expect(derive(d).conflicts.map((c) => c.kind)).toEqual(['pin-on-drilled-hole']);
  });

  it('assigns a wire with one drilled end to the net of the other end', () => {
    const d = doc(H, {
      cuts: [{ id: 'c', kind: 'hole', at: pos(0, 0) }],
      wires: [{ id: 'w', from: pos(0, 0), to: pos(2, 1), side: 'top' }],
    });
    expect(netAt(derive(d), pos(2, 1))?.wires).toEqual(['w']);
  });

  it('puts a wire with both ends drilled in no net', () => {
    const d = doc(H, {
      cuts: [
        { id: 'a', kind: 'hole', at: pos(0, 0) },
        { id: 'b', kind: 'hole', at: pos(0, 1) },
      ],
      wires: [{ id: 'w', from: pos(0, 0), to: pos(0, 1), side: 'top' }],
    });
    expect(derive(d).nets.flatMap((n) => n.wires)).toEqual([]);
  });
});

describe('derive – components', () => {
  it('places pins and assigns them to nets', () => {
    const r1 = twoPin('R1', pos(0, 0));
    const r2 = twoPin('R2', pos(2, 1), 2, 90); // pins at (2,1) and (2,3) → (2,3) off board
    const m = derive(doc(H, { components: [r1] }));
    expect(m.occupancy.get('0,0')).toEqual([{ kind: 'pin', componentId: 'R1', pinId: '1' }]);
    expect(netAt(m, pos(0, 0))?.pins).toEqual([
      { componentId: 'R1', pinId: '1' },
      { componentId: 'R1', pinId: '2' },
    ]);

    const m2 = derive(doc(H, { components: [r2] }));
    expect(m2.conflicts).toEqual([
      {
        kind: 'off-board',
        holes: [pos(2, 3)],
        occupants: [{ kind: 'pin', componentId: 'R2', pinId: '2' }],
      },
    ]);
  });

  it('rotates pins clockwise around the anchor', () => {
    const r = twoPin('R1', pos(2, 0), 2, 90);
    const m = derive(doc(H, { components: [r] }));
    expect([...m.occupancy.keys()].sort()).toEqual(['2,0', '2,2']);
  });

  it('reports multiply occupied holes', () => {
    const m = derive(
      doc(H, {
        components: [twoPin('R1', pos(0, 0)), twoPin('R2', pos(2, 0))],
      }),
    );
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]).toMatchObject({ kind: 'multi-occupied', holes: [pos(2, 0)] });
    expect(m.conflicts[0]?.occupants).toHaveLength(2);
  });

  it('reports pins on drilled holes', () => {
    const m = derive(
      doc(H, {
        components: [twoPin('R1', pos(0, 0))],
        cuts: [{ id: 'c', kind: 'hole', at: pos(2, 0) }],
      }),
    );
    expect(m.conflicts).toEqual([
      {
        kind: 'pin-on-drilled-hole',
        holes: [pos(2, 0)],
        occupants: [{ kind: 'pin', componentId: 'R1', pinId: '2' }],
      },
    ]);
  });
});

describe('derive – library check', () => {
  const twoPinDef: FootprintDef = {
    id: 'two-pin',
    category: 'passive',
    designatorPrefix: 'R',
    params: [{ key: 'span', type: 'int', default: 2 }],
    build: (params) => ({
      pins: [
        { id: '1', offset: pos(0, 0) },
        { id: '2', offset: pos(Number(params.span), 0) },
      ],
      body: [],
    }),
  };
  const library = createLibrary([twoPinDef]);

  it('accepts snapshots matching the library, in any order and with names', () => {
    const pins: PinDef[] = [
      { id: '2', offset: pos(2, 0), name: 'B' },
      { id: '1', offset: pos(0, 0) },
    ];
    const m = derive(doc(H, { components: [{ ...twoPin('R1', pos(0, 0)), pins }] }), library);
    expect(m.outdatedComponents).toEqual([]);
    expect(m.unknownFootprints).toEqual([]);
  });

  it('flags outdated snapshots and unknown footprints', () => {
    const outdated = { ...twoPin('R1', pos(0, 0)), params: { span: 3 } };
    const unknown = { ...twoPin('R2', pos(0, 1)), footprint: 'nope' };
    const m = derive(doc(H, { components: [outdated, unknown] }), library);
    expect(m.outdatedComponents).toEqual(['R1']);
    expect(m.unknownFootprints).toEqual(['R2']);
  });

  it('keeps using the snapshot for nets even if outdated', () => {
    const outdated = { ...twoPin('R1', pos(0, 0)), params: { span: 3 } };
    const m = derive(doc(H, { components: [outdated] }), library);
    expect([...m.occupancy.keys()].sort()).toEqual(['0,0', '2,0']);
  });
});

// --- Properties -----------------------------------------------------------

const arbBoard = fc.record({
  cols: fc.integer({ min: 1, max: 8 }),
  rows: fc.integer({ min: 1, max: 8 }),
  type: fc.constantFrom(...BOARD_TYPES),
  stripDirection: fc.constantFrom('horizontal' as const, 'vertical' as const),
});

const arbPosIn = (b: Board) =>
  fc.record({
    col: fc.integer({ min: 0, max: b.cols - 1 }),
    row: fc.integer({ min: 0, max: b.rows - 1 }),
  });

const arbCut = (b: Board) =>
  fc.record({
    id: fc.uuid(),
    kind: fc.constantFrom('hole' as const, 'gap' as const),
    at: arbPosIn(b),
  });

const arbWire = (b: Board) =>
  fc.record({
    id: fc.uuid(),
    from: arbPosIn(b),
    to: arbPosIn(b),
    side: fc.constantFrom('top' as const, 'bottom' as const),
  });

const arbDoc = arbBoard.chain((board) =>
  fc.record({
    board: fc.constant(board),
    components: fc.constant([] as ComponentInstance[]),
    cuts: fc.array(arbCut(board), { maxLength: 10 }),
    wires: fc.array(arbWire(board), { maxLength: 6 }),
  }),
);

const arbDocWithExtra = arbDoc.chain((d) =>
  fc.record({ d: fc.constant(d), cut: arbCut(d.board), wire: arbWire(d.board) }),
);

describe('derive – properties', () => {
  it('partitions all holes into nets', () => {
    fc.assert(
      fc.property(arbDoc, (d) => {
        const m = derive(d);
        const keys = m.nets.flatMap((n) => n.holes.map(holeKey));
        expect(keys).toHaveLength(d.board.cols * d.board.rows);
        expect(new Set(keys).size).toBe(keys.length);
        for (const n of m.nets) {
          for (const h of n.holes) {
            expect(m.netOfHole.get(holeKey(h))).toBe(n.id);
          }
        }
      }),
    );
  });

  it('has one net per strip and per single pad without cuts and wires', () => {
    fc.assert(
      fc.property(arbBoard, (board) => {
        const n = derive(createEmptyDocument(board)).nets.length;
        const joined = boardStrips(board).reduce((sum, s) => sum + stripHoles(s).length - 1, 0);
        expect(n).toBe(board.cols * board.rows - joined);
        if (board.type === 'stripboard') {
          expect(n).toBe(board.stripDirection === 'horizontal' ? board.rows : board.cols);
        }
      }),
    );
  });

  it('never reduces the number of nets by adding a cut', () => {
    fc.assert(
      fc.property(arbDocWithExtra, ({ d, cut }) => {
        const before = derive(d).nets.length;
        const after = derive({ ...d, cuts: [...d.cuts, cut] }).nets.length;
        expect(after).toBeGreaterThanOrEqual(before);
      }),
    );
  });

  it('never increases the number of nets by adding a wire', () => {
    fc.assert(
      fc.property(arbDocWithExtra, ({ d, wire }) => {
        const before = derive(d).nets.length;
        const after = derive({ ...d, wires: [...d.wires, wire] }).nets.length;
        expect(after).toBeLessThanOrEqual(before);
      }),
    );
  });

  it('does not depend on the order of cuts and wires', () => {
    fc.assert(
      fc.property(arbDoc, (d) => {
        const a = derive(d);
        const b = derive({ ...d, cuts: [...d.cuts].reverse(), wires: [...d.wires].reverse() });
        const partition = (m: typeof a) =>
          m.nets.map((n) => n.holes.map(holeKey).sort().join(' ')).sort();
        expect(partition(b)).toEqual(partition(a));
      }),
    );
  });
});
