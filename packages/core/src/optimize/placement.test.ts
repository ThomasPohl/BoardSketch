import { describe, expect, it } from 'vitest';
import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { createComponent } from '../edit/actions';
import { resistorAxial } from '../library/builtin';
import {
  type Board,
  type BoardDocument,
  createEmptyDocument,
  type Wire,
} from '../model/document';
import type { GridPos, Rotation } from '../model/grid';
import { sameCircuit } from './connectivity';
import { layoutMetrics } from './metrics';
import { searchPlacements } from './placement';

const H: Board = { cols: 20, rows: 12, stripDirection: 'horizontal' };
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
});
