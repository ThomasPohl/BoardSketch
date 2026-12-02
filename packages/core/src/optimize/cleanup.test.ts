import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { createComponent } from '../edit/actions';
import { resistorAxial } from '../library/builtin';
import {
  type Board,
  type BoardDocument,
  type Cut,
  createEmptyDocument,
  type Wire,
} from '../model/document';
import type { GridPos, Rotation } from '../model/grid';
import { cleanupLayout, trimBoard } from './cleanup';
import { connectivityKey, sameCircuit } from './connectivity';
import { layoutMetrics } from './metrics';

const H: Board = { cols: 20, rows: 12, type: 'stripboard', stripDirection: 'horizontal' };
const pos = (col: number, row: number): GridPos => ({ col, row });
const gap = (id: string, at: GridPos): Cut => ({ id, kind: 'gap', at });
const drill = (id: string, at: GridPos): Cut => ({ id, kind: 'hole', at });
const wire = (id: string, from: GridPos, to: GridPos, side: Wire['side'] = 'top'): Wire => ({
  id,
  from,
  to,
  side,
});

function withResistor(
  doc: BoardDocument,
  id: string,
  at: GridPos,
  rotation: Rotation = 0,
): BoardDocument {
  const c = createComponent(doc, resistorAxial, { id, position: at, rotation });
  return { ...doc, components: [...doc.components, c] };
}

/** Two vertical resistors whose top pins are on row 2, at columns 2 and 10. */
function twoResistors(board: Board = H): BoardDocument {
  let doc = createEmptyDocument(board);
  doc = withResistor(doc, 'r1', pos(2, 2));
  doc = withResistor(doc, 'r2', pos(10, 2));
  return doc;
}

/** Two vertical resistors on separate strips: pins at (2,2), (2,6), (10,4) and (10,8). */
function staggeredResistors(): BoardDocument {
  let doc = createEmptyDocument(H);
  doc = withResistor(doc, 'r1', pos(2, 2));
  doc = withResistor(doc, 'r2', pos(10, 4));
  return doc;
}

describe('cleanupLayout', () => {
  it('removes a cut that separates nothing', () => {
    const doc = { ...twoResistors(), cuts: [gap('far', pos(15, 9))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedCuts).toBe(1);
    expect(result.doc.cuts).toEqual([]);
    expect(sameCircuit(doc, result.doc)).toBe(true);
  });

  it('keeps a cut that separates two pins', () => {
    const doc = { ...twoResistors(), cuts: [gap('between', pos(4, 2))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedCuts).toBe(0);
    expect(result.doc).toBe(doc);
  });

  it('keeps one of two cuts that are only redundant on their own', () => {
    // Pin at column 2, empty strip piece in between, pin at column 10.
    const doc = { ...twoResistors(), cuts: [gap('a', pos(4, 2)), gap('b', pos(7, 2))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedCuts).toBe(1);
    expect(result.doc.cuts).toHaveLength(1);
    expect(sameCircuit(doc, result.doc)).toBe(true);
  });

  it('removes duplicate cuts but keeps the needed one', () => {
    const doc = {
      ...twoResistors(),
      cuts: [gap('a', pos(4, 2)), gap('dup', pos(4, 2)), drill('d', pos(6, 2))],
    };
    const result = cleanupLayout(doc, { trim: false });
    expect(sameCircuit(doc, result.doc)).toBe(true);
    expect(result.doc.cuts).toHaveLength(1);
    expect(result.removedCuts).toBe(2);
    expect(result.duplicateCuts).toBe(1);
  });

  it('removes a wire between holes that are already connected', () => {
    const doc = { ...twoResistors(), wires: [wire('w', pos(11, 5), pos(14, 5))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedWires).toBe(1);
    expect(sameCircuit(doc, result.doc)).toBe(true);
  });

  it('keeps a wire that joins two strips with pins', () => {
    const doc = { ...staggeredResistors(), wires: [wire('w', pos(3, 2), pos(8, 4))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedWires).toBe(0);
    expect(result.doc).toBe(doc);
  });

  it('keeps one of two parallel wires', () => {
    const doc = {
      ...staggeredResistors(),
      wires: [wire('w1', pos(3, 2), pos(8, 4)), wire('w2', pos(3, 2), pos(8, 4), 'bottom')],
    };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedWires).toBe(1);
    expect(result.doc.wires).toHaveLength(1);
    expect(sameCircuit(doc, result.doc)).toBe(true);
  });

  it('removes wires between strips without pins', () => {
    const doc = { ...staggeredResistors(), wires: [wire('w', pos(3, 3), pos(8, 5))] };
    const result = cleanupLayout(doc, { trim: false });
    expect(result.removedWires).toBe(1);
    expect(sameCircuit(doc, result.doc)).toBe(true);
  });

  it('removes a wire that becomes redundant once a cut is gone', () => {
    // The cut at column 7 only splits an empty strip piece from the pin at column 10;
    // without it, the wire from column 2 to 10 parallel to the strip is redundant.
    const doc = {
      ...twoResistors(),
      cuts: [gap('c', pos(15, 2))],
      wires: [wire('w', pos(11, 2), pos(18, 2))],
    };
    const result = cleanupLayout(doc, { trim: false });
    expect(sameCircuit(doc, result.doc)).toBe(true);
    expect(result.doc.cuts).toEqual([]);
    expect(result.doc.wires).toEqual([]);
  });

  it('respects the options', () => {
    const doc = {
      ...twoResistors(),
      cuts: [gap('far', pos(15, 9))],
      wires: [wire('w', pos(11, 5), pos(14, 5))],
    };
    const noCuts = cleanupLayout(doc, { cuts: false, trim: false });
    expect(noCuts.doc.cuts).toHaveLength(1);
    expect(noCuts.doc.wires).toHaveLength(0);
    const noWires = cleanupLayout(doc, { wires: false, trim: false });
    expect(noWires.doc.cuts).toHaveLength(0);
    expect(noWires.doc.wires).toHaveLength(1);
  });

  it('shrinks the board to the used area and moves everything with it', () => {
    const doc = twoResistors();
    const result = cleanupLayout(doc);
    expect(result.trimmed).toBe(true);
    // Columns 2…10, rows 2…6.
    expect(result.doc.board).toEqual({
      cols: 9,
      rows: 5,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    expect(result.doc.components.map((c) => c.position)).toEqual([pos(0, 0), pos(8, 0)]);
    expect(sameCircuit(doc, result.doc)).toBe(true);
    expect(result.before.holes).toBe(240);
    expect(result.after.holes).toBe(45);
  });

  it('does not trim when asked not to', () => {
    const result = cleanupLayout(twoResistors(), { trim: false });
    expect(result.trimmed).toBe(false);
    expect(result.doc.board).toEqual(H);
  });

  it('trims after removing waste at the edge', () => {
    const doc = { ...twoResistors(), cuts: [gap('far', pos(19, 11))] };
    const result = cleanupLayout(doc);
    expect(result.doc.board.cols).toBe(9);
    expect(result.doc.board.rows).toBe(5);
  });

  it('works with vertical strips', () => {
    const board: Board = { cols: 12, rows: 20, type: 'stripboard', stripDirection: 'vertical' };
    const doc = { ...twoResistors(board), cuts: [gap('far', pos(9, 15))] };
    const result = cleanupLayout(doc);
    expect(sameCircuit(doc, result.doc)).toBe(true);
    expect(result.doc.cuts).toEqual([]);
    expect(result.doc.board.stripDirection).toBe('vertical');
  });

  it('returns the same document if there is nothing to do', () => {
    const tight = cleanupLayout(twoResistors()).doc;
    const again = cleanupLayout(tight);
    expect(again.doc).toBe(tight);
    expect(again.removedCuts).toBe(0);
    expect(again.removedWires).toBe(0);
    expect(again.trimmed).toBe(false);
    expect(again.after).toEqual(again.before);
  });

  it('leaves an empty board alone', () => {
    const doc = createEmptyDocument(H);
    expect(cleanupLayout(doc).doc).toBe(doc);
  });

  it('keeps the reference netlist', () => {
    const reference = { components: [], nets: [] };
    const doc = { ...twoResistors(), reference };
    expect(cleanupLayout(doc).doc.reference).toBe(reference);
  });
});

describe('trimBoard', () => {
  it('does not trim a board with an item off the board', () => {
    const doc = withResistor(createEmptyDocument(H), 'r', pos(18, 10));
    expect(derive(doc).conflicts.length).toBeGreaterThan(0);
    expect(trimBoard(doc)).toBe(doc);
  });

  it('keeps a gap together with the hole after it', () => {
    const doc = { ...twoResistors(), cuts: [gap('g', pos(4, 2))] };
    const trimmed = trimBoard(doc);
    expect(trimmed.cuts[0]?.at).toEqual(pos(2, 0));
    expect(connectivityKey(derive(trimmed))).toBe(connectivityKey(derive(doc)));
  });
});

describe('trimBoard with keepOrigin', () => {
  it('only cuts at the right and bottom, so nothing moves', () => {
    const doc = twoResistors();
    const trimmed = trimBoard(doc, { keepOrigin: true });
    expect(trimmed.board).toEqual({
      cols: 11,
      rows: 7,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    expect(trimmed.components.map((c) => c.position)).toEqual([pos(2, 2), pos(10, 2)]);
    expect(sameCircuit(doc, trimmed)).toBe(true);
  });

  it('is what cleanupLayout does when a part is fixed', () => {
    const doc = twoResistors();
    const fixed = {
      ...doc,
      components: doc.components.map((c) => (c.id === 'r1' ? { ...c, fixed: true as const } : c)),
    };
    const result = cleanupLayout(fixed);
    expect(result.doc.components.map((c) => c.position)).toEqual([pos(2, 2), pos(10, 2)]);
    expect(result.doc.board.cols).toBe(11);
  });
});

describe('layoutMetrics', () => {
  it('counts cuts and wires', () => {
    const doc = {
      ...twoResistors(),
      cuts: [gap('a', pos(4, 2))],
      wires: [wire('w1', pos(0, 0), pos(3, 4)), wire('w2', pos(0, 0), pos(0, 2), 'bottom')],
    };
    expect(layoutMetrics(doc)).toEqual({
      cols: 20,
      rows: 12,
      holes: 240,
      cuts: 1,
      wires: 2,
      topWires: 1,
      bottomWires: 1,
      wireLength: 7,
    });
  });
});

// --- Random layouts ---------------------------------------------------------

/** Small deterministic random generator so failures are reproducible. */
function random(seed: number) {
  let s = seed >>> 0;
  return (max: number) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
}

function randomDocument(seed: number): BoardDocument {
  const next = random(seed);
  const board: Board = {
    cols: 8 + next(10),
    rows: 6 + next(8),
    type: 'stripboard',
    stripDirection: next(2) === 0 ? 'horizontal' : 'vertical',
  };
  const at = (): GridPos => pos(next(board.cols), next(board.rows));
  let doc = createEmptyDocument(board);
  for (let i = 0; i < 1 + next(5); i++) {
    const rotation = [0, 90, 180, 270][next(4)] as Rotation;
    const c = createComponent(doc, resistorAxial, { id: `r${i}`, position: at(), rotation });
    doc = { ...doc, components: [...doc.components, c] };
  }
  const cuts: Cut[] = [];
  for (let i = 0; i < next(14); i++) {
    cuts.push(next(2) === 0 ? gap(`c${i}`, at()) : drill(`c${i}`, at()));
  }
  const wires: Wire[] = [];
  for (let i = 0; i < next(8); i++) {
    wires.push(wire(`w${i}`, at(), at(), next(2) === 0 ? 'top' : 'bottom'));
  }
  return { ...doc, cuts, wires };
}

describe('cleanupLayout on random layouts', () => {
  it('never changes the circuit, never adds anything, and is stable', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const doc = randomDocument(seed);
      const result = cleanupLayout(doc);
      expect(sameCircuit(doc, result.doc), `seed ${seed}`).toBe(true);
      const { before, after } = result;
      expect(after.cuts, `seed ${seed}`).toBeLessThanOrEqual(before.cuts);
      expect(after.wires, `seed ${seed}`).toBeLessThanOrEqual(before.wires);
      expect(after.holes, `seed ${seed}`).toBeLessThanOrEqual(before.holes);
      expect(derive(result.doc).conflicts.length, `seed ${seed}`).toBeLessThanOrEqual(
        derive(doc).conflicts.length,
      );
      const again = cleanupLayout(result.doc);
      expect(again.doc, `seed ${seed}`).toBe(result.doc);
    }
  });
});
