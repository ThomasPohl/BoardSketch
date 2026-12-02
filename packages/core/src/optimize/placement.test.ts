import { describe, expect, it } from 'vitest';
import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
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
import { compareLayouts } from './compare';
import { sameCircuit } from './connectivity';
import { layoutMetrics } from './metrics';
import { rotateInPlace, searchPlacements } from './placement';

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

/** Two resistors far apart, joined by a wire from r1 pin 2 to r2 pin 1. */
function scattered(): BoardDocument {
  let doc = createEmptyDocument(H);
  doc = withResistor(doc, 'r1', pos(0, 0));
  doc = withResistor(doc, 'r2', pos(17, 5));
  const wire: Wire = { id: 'w', from: pos(2, 4), to: pos(16, 5), side: 'top' };
  return { ...doc, wires: [wire] };
}

const where = (doc: BoardDocument, id: string) => doc.components.find((c) => c.id === id);

describe('searchPlacements', () => {
  it('packs scattered parts into a smaller board without changing the circuit', () => {
    const doc = scattered();
    const variants = searchPlacements(doc, {
      newId: counter(),
      iterations: 300,
      presets: ['compact'],
    });
    expect(variants).toHaveLength(1);
    const [variant] = variants;
    if (!variant) {
      throw new Error('no variant');
    }
    expect(variant.preset).toBe('compact');
    expect(sameCircuit(doc, variant.doc)).toBe(true);
    expect(variant.metrics.holes).toBeLessThan(layoutMetrics(doc).holes);
    expect(variant.moved).toBeGreaterThan(0);
    expect(overlappingBodies(variant.doc)).toEqual([]);
    expect(derive(variant.doc).conflicts).toEqual([]);
  });

  it('is reproducible for the same seed', () => {
    const doc = scattered();
    const run = () =>
      searchPlacements(doc, { newId: counter(), iterations: 150, presets: ['compact'] }).map((v) =>
        v.doc.components.map((c) => [c.position, c.rotation]),
      );
    expect(run()).toEqual(run());
  });

  it('does not move locked parts', () => {
    const doc = scattered();
    const variants = searchPlacements(doc, {
      newId: counter(),
      iterations: 200,
      presets: ['compact'],
      locked: ['r1'],
    });
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      // r1 sits in the corner, so trimming the board does not shift it.
      expect(where(v.doc, 'r1')?.position).toEqual(pos(0, 0));
      expect(where(v.doc, 'r1')?.rotation).toBe(0);
    }
  });

  it('finds nothing to do if every part is locked', () => {
    const doc = scattered();
    expect(
      searchPlacements(doc, { newId: counter(), iterations: 50, locked: ['r1', 'r2'] }),
    ).toEqual([]);
  });

  it('reports its progress up to the total', () => {
    const calls: [number, number][] = [];
    searchPlacements(scattered(), {
      newId: counter(),
      iterations: 50,
      presets: ['compact', 'balanced'],
      onProgress: (done, total) => calls.push([done, total]),
    });
    expect(calls[calls.length - 1]).toEqual([100, 100]);
  });

  it('keeps every pin on the board and never adds overlaps', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const doc = scattered();
      const variants = searchPlacements(doc, { newId: counter(), iterations: 80, seed });
      for (const v of variants) {
        expect(sameCircuit(doc, v.doc), `seed ${seed}`).toBe(true);
        expect(overlappingBodies(v.doc).length, `seed ${seed}`).toBeLessThanOrEqual(0);
        const { cols, rows } = v.doc.board;
        const pins = v.doc.components.flatMap((c) => resolvePins(c));
        const inside = pins.every(
          (p) => p.pos.col >= 0 && p.pos.row >= 0 && p.pos.col < cols && p.pos.row < rows,
        );
        expect(inside, `seed ${seed}`).toBe(true);
      }
    }
  });

  it('never proposes a variant that is worse than the layout, except a smaller "compact" one', () => {
    for (const boardSize of ['shrink', 'keep'] as const) {
      for (let seed = 1; seed <= 8; seed++) {
        const doc = scattered();
        const before = layoutMetrics(doc);
        const variants = searchPlacements(doc, {
          newId: counter(),
          iterations: 120,
          seed,
          boardSize,
        });
        for (const v of variants) {
          const label = `${boardSize} seed ${seed} ${v.preset}`;
          const { better, worse } = compareLayouts(before, v.metrics);
          expect(better.length, label).toBeGreaterThan(0);
          if (v.preset === 'compact' && v.metrics.holes < before.holes) {
            continue;
          }
          expect(worse, label).toEqual([]);
        }
      }
    }
  });

  it('lets "compact" pay for a smaller board with more cuts and wires', () => {
    // Two resistors in a row, joined by their strip: no cuts, no wires, but a wide board.
    let doc = createEmptyDocument({ ...H, cols: 12, rows: 5 });
    doc = withResistor(doc, 'r1', pos(0, 0));
    doc = withResistor(doc, 'r2', pos(11, 0));
    const before = layoutMetrics(doc);
    const [compact] = searchPlacements(doc, {
      newId: counter(),
      iterations: 300,
      presets: ['compact'],
    });
    expect(compact?.metrics.holes).toBeLessThan(before.holes);
    // The other presets may not trade: without cuts and wires, only a smaller board is better.
    for (const v of searchPlacements(doc, {
      newId: counter(),
      iterations: 300,
      presets: ['balanced', 'fewCuts'],
    })) {
      expect(compareLayouts(before, v.metrics).worse, v.preset).toEqual([]);
    }
  });

  it('proposes nothing if the layout cannot be improved without getting worse somewhere', () => {
    // Already as small as it gets, without cuts and wires: one resistor on a board of its size.
    const doc = withResistor(createEmptyDocument({ ...H, cols: 1, rows: 5 }), 'r1', pos(0, 0));
    expect(derive(doc).conflicts).toEqual([]);
    expect(
      doc.components.flatMap((c) => resolvePins(c)).every((p) => p.pos.row < 5 && p.pos.col < 1),
    ).toBe(true);
    expect(searchPlacements(doc, { newId: counter(), iterations: 100 })).toEqual([]);
  });
});

describe('searchPlacements board size', () => {
  it('leaves the board size alone with `keep`', () => {
    const doc = scattered();
    const variants = searchPlacements(doc, {
      newId: counter(),
      iterations: 200,
      boardSize: 'keep',
    });
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      expect(v.doc.board).toEqual(doc.board);
      expect(v.preset).not.toBe('compact');
      expect(sameCircuit(doc, v.doc)).toBe(true);
    }
  });

  /** Two resistors side by side on a board just too short to move one down. */
  function cramped(): BoardDocument {
    let doc = createEmptyDocument({
      cols: 2,
      rows: 5,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    doc = withResistor(doc, 'r1', pos(0, 0));
    doc = withResistor(doc, 'r2', pos(1, 0));
    // Without cuts the neighbouring pins would be one net.
    const cuts: Cut[] = [
      { id: 'c1', kind: 'gap', at: pos(0, 0) },
      { id: 'c2', kind: 'gap', at: pos(0, 4) },
    ];
    return { ...doc, cuts };
  }

  it('cannot get rid of the cuts on the same board', () => {
    const variants = searchPlacements(cramped(), {
      newId: counter(),
      iterations: 300,
      presets: ['fewCuts'],
    });
    expect(variants.every((v) => v.metrics.cuts >= 2)).toBe(true);
  });

  it('may enlarge the board with `grow` if that saves cuts', () => {
    const doc = cramped();
    const variants = searchPlacements(doc, {
      newId: counter(),
      iterations: 300,
      presets: ['fewCuts'],
      boardSize: 'grow',
    });
    const [variant] = variants;
    if (!variant) {
      throw new Error('no variant');
    }
    expect(variant.metrics.cuts).toBe(0);
    expect(variant.doc.board.rows).toBeGreaterThan(doc.board.rows);
    expect(sameCircuit(doc, variant.doc)).toBe(true);
  });
});

describe('searchPlacements with fixed parts', () => {
  it('never moves a fixed part and keeps it on the same hole', () => {
    const base = scattered();
    const doc = {
      ...base,
      components: base.components.map((c) =>
        c.id === 'r2' ? { ...c, position: pos(4, 3), fixed: true as const } : c,
      ),
    };
    const variants = searchPlacements(doc, { newId: counter(), iterations: 200 });
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      expect(where(v.doc, 'r2')?.position).toEqual(pos(4, 3));
      expect(where(v.doc, 'r2')?.rotation).toBe(0);
    }
  });
});

/**
 * Two resistors joined crosswise (r1.1 with r2.2, r1.2 with r2.1). As placed,
 * both strips need a cut and two wires cross over; with r2 turned round, the
 * strips do it all.
 */
function crosswise(): BoardDocument {
  let doc = createEmptyDocument({ ...H, cols: 6, rows: 5 });
  doc = withResistor(doc, 'r1', pos(0, 0));
  doc = withResistor(doc, 'r2', pos(3, 0));
  return {
    ...doc,
    cuts: [
      { id: 'c1', kind: 'gap', at: pos(1, 0) },
      { id: 'c2', kind: 'gap', at: pos(1, 4) },
    ],
    wires: [
      { id: 'w1', from: pos(1, 0), to: pos(4, 4), side: 'top' },
      { id: 'w2', from: pos(1, 4), to: pos(4, 0), side: 'top' },
    ],
  };
}

describe('rotateInPlace', () => {
  it('turns a two-pin part round on the same holes', () => {
    const doc = withResistor(createEmptyDocument(H), 'r', pos(5, 2));
    const r = doc.components[0];
    if (!r) {
      throw new Error('no part');
    }
    const holes = (c: typeof r) =>
      resolvePins(c).map((p) => `${p.pinId}:${p.pos.col},${p.pos.row}`);
    expect(holes(r)).toEqual(['1:5,2', '2:5,6']);
    expect(holes(rotateInPlace(r, 180))).toEqual(['1:5,6', '2:5,2']);
  });

  it('keeps the middle of the pins where it is for a quarter turn', () => {
    const doc = withResistor(createEmptyDocument(H), 'r', pos(5, 2));
    const r = doc.components[0];
    if (!r) {
      throw new Error('no part');
    }
    const turned = resolvePins(rotateInPlace(r, 90)).map((p) => p.pos);
    expect(turned.map((p) => p.row)).toEqual([4, 4]);
    expect(turned.map((p) => p.col).sort((a, b) => a - b)).toEqual([3, 7]);
  });
});

describe('searchPlacements by turning parts', () => {
  it('turns a part round instead of crossing two wires, without moving anything', () => {
    const doc = crosswise();
    expect(derive(doc).conflicts).toEqual([]);
    const [variant] = searchPlacements(doc, { newId: counter(), presets: ['rotate'] });
    expect(variant?.preset).toBe('rotate');
    expect(variant && sameCircuit(doc, variant.doc)).toBe(true);
    expect(variant?.metrics).toMatchObject({ cuts: 0, wires: 0 });
    // Either part may be the one turned round; it stays on its holes.
    const rotations = ['r1', 'r2'].map((id) => where(variant?.doc ?? doc, id)?.rotation);
    expect(rotations.sort()).toEqual([0, 180]);
    expect(variant?.moved).toBe(1);
    const holes = (d: BoardDocument) =>
      d.components.flatMap((c) => resolvePins(c).map((p) => `${p.pos.col},${p.pos.row}`)).sort();
    expect(variant && holes(variant.doc)).toEqual(holes(doc));
  });

  it('leaves fixed parts alone when turning', () => {
    const doc = crosswise();
    const fixed = {
      ...doc,
      components: doc.components.map((c) => ({ ...c, fixed: true as const })),
    };
    expect(searchPlacements(fixed, { newId: counter(), presets: ['rotate'] })).toEqual([]);
  });

  it('finds the turn in the other presets too', () => {
    for (const preset of ['balanced', 'fewCuts'] as const) {
      const [variant] = searchPlacements(crosswise(), {
        newId: counter(),
        iterations: 200,
        presets: [preset],
      });
      expect(variant?.metrics.cuts, preset).toBe(0);
      expect(variant?.metrics.wires, preset).toBe(0);
    }
  });
});
