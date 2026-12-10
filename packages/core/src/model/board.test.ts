import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cutStripsUnderIcs, icCutPositions } from '../check/ic-cuts';
import { derive, netAt } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { addWire, createComponent, toggleCut } from '../edit/actions';
import { cutTarget } from '../edit/hit';
import { dip, resistorAxial } from '../library/builtin';
import { partitionKey, pinGroups } from '../optimize/connectivity';
import { routeForPlacement } from '../optimize/route';
import {
  BOARD_TYPE_SIZES,
  BOARD_TYPES,
  boardStrips,
  holeIndex,
  nextAlongStrip,
  padKinds,
  presetStrips,
  prevAlongStrip,
  sameBoard,
  stripHoles,
} from './board';
import { type Board, type BoardType, createEmptyDocument } from './document';
import { type GridPos, holeKey } from './grid';

const pos = (col: number, row: number): GridPos => ({ col, row });
const board = (type: BoardType, cols = 30, rows = 17, horizontal = true): Board => ({
  cols,
  rows,
  type,
  stripDirection: horizontal ? 'horizontal' : 'vertical',
});

/** Whether the bare copper (no cuts, no wires) joins two holes. */
function joined(b: Board, a: GridPos, c: GridPos): boolean {
  const m = derive(createEmptyDocument(b));
  return netAt(m, a)?.id === netAt(m, c)?.id;
}

describe('copper presets', () => {
  it('stripboard has one strip per row or column', () => {
    expect(presetStrips('stripboard', 4, 2, 'horizontal')).toEqual([
      { from: pos(0, 0), to: pos(3, 0) },
      { from: pos(0, 1), to: pos(3, 1) },
    ]);
    expect(presetStrips('stripboard', 2, 3, 'vertical')).toEqual([
      { from: pos(0, 0), to: pos(0, 2) },
      { from: pos(1, 0), to: pos(1, 2) },
    ]);
  });

  it('perfboard has single pads only', () => {
    const b = board('perfboard', 5, 5);
    expect(boardStrips(b)).toEqual([]);
    expect(nextAlongStrip(b, pos(1, 1))).toBeUndefined();
    expect(derive(createEmptyDocument(b)).nets).toHaveLength(25);
  });

  it('tripad joins three holes; a short rest at the end stays a pad', () => {
    expect(presetStrips('tripad', 8, 1, 'horizontal')).toEqual([
      { from: pos(0, 0), to: pos(2, 0) },
      { from: pos(3, 0), to: pos(5, 0) },
      { from: pos(6, 0), to: pos(7, 0) },
    ]);
    expect(presetStrips('tripad', 7, 1, 'horizontal')).toHaveLength(2);
    const b = board('tripad', 9, 3, false);
    expect(joined(b, pos(1, 0), pos(1, 2))).toBe(true);
    expect(joined(b, pos(1, 0), pos(2, 0))).toBe(false);
  });

  it('breadboard has power rails and columns of five on both sides of the channel', () => {
    const b = board('breadboard');
    // Rails along the board
    for (const row of [0, 1, 15, 16]) {
      expect(joined(b, pos(0, row), pos(29, row))).toBe(true);
    }
    expect(joined(b, pos(0, 0), pos(0, 1))).toBe(false);
    // Terminal columns
    expect(joined(b, pos(4, 3), pos(4, 7))).toBe(true);
    expect(joined(b, pos(4, 9), pos(4, 13))).toBe(true);
    expect(joined(b, pos(4, 7), pos(4, 9))).toBe(false);
    expect(joined(b, pos(4, 3), pos(5, 3))).toBe(false);
    // No copper in the spacer rows and the channel
    for (const row of [2, 8, 14]) {
      expect(nextAlongStrip(b, pos(4, row))).toBeUndefined();
      expect(prevAlongStrip(b, pos(4, row))).toBeUndefined();
    }
  });

  it('turns the breadboard with the strip direction', () => {
    const b = board('breadboard', 17, 30, false);
    expect(joined(b, pos(0, 0), pos(0, 29))).toBe(true);
    expect(joined(b, pos(3, 4), pos(7, 4))).toBe(true);
    expect(joined(b, pos(7, 4), pos(9, 4))).toBe(false);
  });

  it('repeats the breadboard pattern on taller boards', () => {
    const b = board('breadboard', 10, 34);
    expect(joined(b, pos(0, 17), pos(9, 17))).toBe(true);
    expect(joined(b, pos(2, 20), pos(2, 24))).toBe(true);
    expect(joined(b, pos(0, 33), pos(9, 33))).toBe(true);
  });

  it('busboard: corner pads, pairs and blocks of three, buses along both sides', () => {
    const b = board('busboard', 17, 19);
    const kinds = padKinds(b);
    const kind = (col: number, row: number) => kinds[holeIndex(b, pos(col, row))];
    /** Groups of joined holes along a row, e.g. "0 1-3 4-6". */
    const groups = (row: number) => {
      const m = derive(createEmptyDocument(b));
      const out: string[] = [];
      let col = 0;
      while (col < 17) {
        let end = col;
        while (end + 1 < 17 && netAt(m, pos(end + 1, row))?.id === netAt(m, pos(col, row))?.id) {
          end++;
        }
        out.push(end === col ? `${col}` : `${col}-${end}`);
        col = end + 1;
      }
      return out.join(' ');
    };
    // Rows 1 and 19: large pad, bare hole, 2, 3 × 3, 2, bare hole, large pad
    for (const row of [0, 18]) {
      expect(groups(row)).toBe('0 1 2-3 4-6 7-9 10-12 13-14 15 16');
      expect([kind(0, row), kind(1, row), kind(15, row), kind(16, row)]).toEqual([
        'large',
        'none',
        'none',
        'large',
      ]);
    }
    // Rows 2 to 18: 5 × 3 in the middle; rows 2 and 18 have bare holes outside
    for (let row = 1; row < 18; row++) {
      expect(groups(row)).toBe('0 1-3 4-6 7-9 10-12 13-15 16');
    }
    for (const row of [1, 17]) {
      expect([kind(0, row), kind(16, row)]).toEqual(['none', 'none']);
    }
    // Rows 3 to 17: a bus of 15 holes on each side
    for (const col of [0, 16]) {
      expect(joined(b, pos(col, 2), pos(col, 16))).toBe(true);
      expect(joined(b, pos(col, 1), pos(col, 2))).toBe(false);
      expect(joined(b, pos(col, 16), pos(col, 17))).toBe(false);
    }
    expect(boardStrips(b)).toHaveLength(2 * 5 + 17 * 5 + 2);
    expect(derive(createEmptyDocument(b)).nets).toHaveLength(2 * 9 + 17 * 5 + 2 + 4);
    expect(BOARD_TYPE_SIZES.busboard).toEqual({ cols: 17, rows: 19 });
  });

  it('turns the busboard with the strip direction', () => {
    const b = board('busboard', 19, 17, false);
    expect(joined(b, pos(2, 0), pos(16, 0))).toBe(true);
    expect(joined(b, pos(5, 1), pos(5, 3))).toBe(true);
    expect(joined(b, pos(0, 2), pos(0, 3))).toBe(true);
    expect(padKinds(b)[holeIndex(b, pos(18, 16))]).toBe('large');
    expect(padKinds(b)[holeIndex(b, pos(0, 1))]).toBe('none');
  });

  it('puts every hole on at most one strip, all on the board', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...BOARD_TYPES),
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 1, max: 40 }),
        fc.constantFrom('horizontal' as const, 'vertical' as const),
        (type: BoardType, cols: number, rows: number, dir: 'horizontal' | 'vertical') => {
          const b: Board = { cols, rows, type, stripDirection: dir };
          const seen = new Set<string>();
          for (const s of boardStrips(b)) {
            const holes = stripHoles(s);
            expect(holes.length).toBeGreaterThan(1);
            for (const h of holes) {
              expect(h.col >= 0 && h.col < cols && h.row >= 0 && h.row < rows).toBe(true);
              expect(seen.has(holeKey(h))).toBe(false);
              seen.add(holeKey(h));
            }
          }
        },
      ),
    );
  });

  it('compares boards by size, type and direction', () => {
    expect(sameBoard(board('tripad'), board('tripad'))).toBe(true);
    expect(sameBoard(board('tripad'), board('perfboard'))).toBe(false);
    expect(sameBoard(board('tripad'), board('tripad', 30, 17, false))).toBe(false);
  });
});

describe('cuts on other board types', () => {
  it('only allows gap cuts between holes of one strip', () => {
    const b = board('breadboard');
    const doc = createEmptyDocument(b);
    const inColumn = toggleCut(doc, { id: 'c1', kind: 'gap', at: pos(4, 5) });
    expect(inColumn.cuts).toHaveLength(1);
    // Last hole of a column, a spacer row and a perfboard hole have no next hole.
    expect(toggleCut(doc, { id: 'c2', kind: 'gap', at: pos(4, 7) }).cuts).toHaveLength(0);
    expect(toggleCut(doc, { id: 'c3', kind: 'gap', at: pos(4, 2) }).cuts).toHaveLength(0);
    const perf = createEmptyDocument(board('perfboard'));
    expect(toggleCut(perf, { id: 'c4', kind: 'gap', at: pos(4, 5) }).cuts).toHaveLength(0);
  });

  it('separates a breadboard column with a gap cut', () => {
    const doc = toggleCut(createEmptyDocument(board('breadboard')), {
      id: 'c1',
      kind: 'gap',
      at: pos(4, 5),
    });
    const m = derive(doc);
    expect(netAt(m, pos(4, 5))?.id).toBe(netAt(m, pos(4, 3))?.id);
    expect(netAt(m, pos(4, 6))?.id).not.toBe(netAt(m, pos(4, 5))?.id);
  });

  it('cut tool targets gaps along each strip in its own direction', () => {
    const b = board('breadboard');
    // Between two rows of a terminal column: gap
    expect(cutTarget(b, { x: 4, y: 5.5 })).toEqual({ kind: 'gap', at: pos(4, 5) });
    // Between two holes of a rail: gap
    expect(cutTarget(b, { x: 4.5, y: 0 })).toEqual({ kind: 'gap', at: pos(4, 0) });
    // Past the end of a terminal column, towards the channel: no copper to cut
    expect(cutTarget(b, { x: 4, y: 7.5 })).toBeNull();
    expect(cutTarget(b, { x: 4, y: 8.5 })).toBeNull();
    // Between two terminal columns: a drilled hole, as on stripboard across the strips
    expect(cutTarget(b, { x: 4.4, y: 5.5 })).toEqual({ kind: 'gap', at: pos(4, 5) });
    expect(cutTarget(b, { x: 4.5, y: 5 })).toEqual({ kind: 'hole', at: pos(5, 5) });
    // Perfboard: always a drilled hole
    expect(cutTarget(board('perfboard'), { x: 4.5, y: 3 })).toEqual({
      kind: 'hole',
      at: pos(5, 3),
    });
  });

  it('keeps stripboard behaviour of the cut tool', () => {
    const b = board('stripboard', 10, 5);
    expect(cutTarget(b, { x: 2.5, y: 1 })).toEqual({ kind: 'gap', at: pos(2, 1) });
    expect(cutTarget(b, { x: 2, y: 1.5 })).toEqual({ kind: 'hole', at: pos(2, 2) });
    expect(cutTarget(b, { x: 9.5, y: 1 })).toBeNull();
  });
});

describe('ICs on a breadboard', () => {
  // Rotated by 90°, pin 1 is at `at` and the opposite pin three rows below.
  const withDip = (at: GridPos) => {
    const empty = createEmptyDocument(board('breadboard'));
    const u1 = createComponent(empty, dip, { id: 'u1', position: at, rotation: 90 });
    return { doc: { ...empty, components: [u1] }, u1 };
  };

  it('needs no cuts across the channel', () => {
    const { doc, u1 } = withDip(pos(10, 7));
    expect(icCutPositions(doc, u1)).toEqual([]);
  });

  it('cuts the columns when the IC sits inside one block', () => {
    const { doc, u1 } = withDip(pos(10, 3));
    let n = 0;
    const cut = cutStripsUnderIcs(doc, ['u1'], () => `c${++n}`);
    expect(cut.cuts.length).toBeGreaterThan(0);
    const m = derive(cut);
    const pins = resolvePins(u1);
    const nets = new Set(pins.map((p) => netAt(m, p.pos)?.id));
    expect(nets.size).toBe(pins.length);
  });
});

describe('routing on perfboard', () => {
  it('connects pins with wires only', () => {
    const b = board('perfboard', 12, 8);
    let doc = createEmptyDocument(b);
    const r1 = createComponent(doc, resistorAxial, { id: 'r1', position: pos(1, 1) });
    const r2 = createComponent(doc, resistorAxial, { id: 'r2', position: pos(1, 4) });
    doc = { ...doc, components: [r1, r2] };
    const [a] = resolvePins(r1);
    const [c] = resolvePins(r2);
    if (!a || !c) {
      throw new Error('no pins');
    }
    const target = pinGroups(
      derive(addWire(doc, { id: 'w', from: a.pos, to: c.pos, side: 'bottom' })),
    );
    let n = 0;
    const routed = routeForPlacement(doc, target, () => `n${++n}`);
    expect(routed.ok).toBe(true);
    expect(routed.doc.cuts).toEqual([]);
    expect(routed.doc.wires.length).toBeGreaterThan(0);
    expect(partitionKey(pinGroups(derive(routed.doc)))).toBe(partitionKey(target));
  });

  it('indexes holes row by row', () => {
    expect(holeIndex(board('perfboard', 12, 8), pos(3, 2))).toBe(27);
  });
});
