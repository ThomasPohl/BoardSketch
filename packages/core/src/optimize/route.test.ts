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
import { cleanupLayout } from './cleanup';
import { pinGroups, sameCircuit } from './connectivity';
import { routeForPlacement } from './route';

const H: Board = { cols: 20, rows: 12, type: 'stripboard', stripDirection: 'horizontal' };
const pos = (col: number, row: number): GridPos => ({ col, row });

function counter() {
  let n = 0;
  return () => `n${++n}`;
}

function withResistor(
  doc: BoardDocument,
  id: string,
  at: GridPos,
  rotation: Rotation = 0,
): BoardDocument {
  const c = createComponent(doc, resistorAxial, { id, position: at, rotation });
  return { ...doc, components: [...doc.components, c] };
}

const pin = (componentId: string, pinId: string) => ({ componentId, pinId });

describe('routeForPlacement', () => {
  it('cuts between neighbouring pins of different nets', () => {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(6, 2));
    // Every pin on its own net.
    const groups = [[pin('r1', '1')], [pin('r1', '2')], [pin('r2', '1')], [pin('r2', '2')]];
    const result = routeForPlacement(doc, groups, counter());
    expect(result.ok).toBe(true);
    // One cut on row 2 (between columns 2 and 6) and one on row 6.
    expect(result.doc.cuts).toHaveLength(2);
    expect(result.doc.wires).toHaveLength(0);
  });

  it('does not cut between pins of the same net', () => {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(6, 2));
    const groups = [[pin('r1', '1'), pin('r2', '1')], [pin('r1', '2')], [pin('r2', '2')]];
    const result = routeForPlacement(doc, groups, counter());
    expect(result.ok).toBe(true);
    expect(result.doc.cuts).toHaveLength(1);
    expect(result.doc.wires).toHaveLength(0);
  });

  it('joins strips of one net with a wire on free holes', () => {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(10, 4));
    const groups = [[pin('r1', '1'), pin('r2', '1')], [pin('r1', '2')], [pin('r2', '2')]];
    const result = routeForPlacement(doc, groups, counter());
    expect(result.ok).toBe(true);
    expect(result.doc.cuts).toHaveLength(0);
    expect(result.doc.wires).toHaveLength(1);
    expect(derive(result.doc).conflicts).toEqual([]);
  });

  it('needs one wire fewer than strip pieces per net', () => {
    // Three separate strips, one net: two wires.
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(10, 4));
    doc = withResistor(doc, 'r3', pos(14, 6));
    const groups = [
      [pin('r1', '1'), pin('r2', '1'), pin('r3', '1')],
      [pin('r1', '2')],
      [pin('r2', '2')],
      [pin('r3', '2')],
    ];
    const result = routeForPlacement(doc, groups, counter());
    expect(result.ok).toBe(true);
    expect(result.doc.wires).toHaveLength(2);
  });

  it('keeps the placement and the rest of the document', () => {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    const result = routeForPlacement(doc, pinGroups(derive(doc)), counter());
    expect(result.doc.components).toBe(doc.components);
    expect(result.doc.board).toBe(doc.board);
  });

  it('reports a circuit the placement cannot realise', () => {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(2, 2));
    // Both parts sit on the same holes but should be on different nets.
    const groups = [[pin('r1', '1')], [pin('r1', '2')], [pin('r2', '1')], [pin('r2', '2')]];
    expect(routeForPlacement(doc, groups, counter()).ok).toBe(false);
  });
});

describe('cleanupLayout with reroute', () => {
  function wasteful(): BoardDocument {
    let doc = createEmptyDocument(H);
    doc = withResistor(doc, 'r1', pos(2, 2));
    doc = withResistor(doc, 'r2', pos(10, 4));
    const wire: Wire = { id: 'w', from: pos(3, 2), to: pos(9, 4), side: 'top' };
    return { ...doc, wires: [wire] };
  }

  it('replaces a long wire by a shorter one', () => {
    const doc = wasteful();
    const result = cleanupLayout(doc, { reroute: true, newId: counter(), trim: false });
    expect(result.rerouted).toBe(true);
    expect(sameCircuit(doc, result.doc)).toBe(true);
    expect(result.after.wireLength).toBeLessThan(result.before.wireLength);
    expect(result.after.wires).toBe(1);
  });

  it('does nothing without the option', () => {
    const doc = wasteful();
    const result = cleanupLayout(doc, { newId: counter(), trim: false });
    expect(result.rerouted).toBe(false);
    expect(result.doc).toBe(doc);
  });
});

// --- Random layouts ---------------------------------------------------------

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
    doc = withResistor(doc, `r${i}`, at(), [0, 90, 180, 270][next(4)] as Rotation);
  }
  const cuts: Cut[] = [];
  for (let i = 0; i < next(14); i++) {
    cuts.push({ id: `c${i}`, kind: next(2) === 0 ? 'gap' : 'hole', at: at() });
  }
  const wires: Wire[] = [];
  for (let i = 0; i < next(8); i++) {
    wires.push({ id: `w${i}`, from: at(), to: at(), side: next(2) === 0 ? 'top' : 'bottom' });
  }
  return { ...doc, cuts, wires };
}

describe('routeForPlacement on random layouts', () => {
  it('realises the same circuit with no more cuts and wires', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const doc = randomDocument(seed);
      const result = routeForPlacement(doc, pinGroups(derive(doc)), counter());
      expect(result.ok, `seed ${seed}`).toBe(true);
      expect(sameCircuit(doc, result.doc), `seed ${seed}`).toBe(true);
      expect(result.doc.cuts.length, `seed ${seed} cuts`).toBeLessThanOrEqual(doc.cuts.length);
      expect(result.doc.wires.length, `seed ${seed} wires`).toBeLessThanOrEqual(doc.wires.length);
      const multi = (d: BoardDocument) =>
        derive(d).conflicts.filter((c) => c.kind === 'multi-occupied').length;
      expect(multi(result.doc), `seed ${seed} conflicts`).toBeLessThanOrEqual(multi(doc));
    }
  });
});
