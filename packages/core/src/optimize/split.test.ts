import { describe, expect, it } from 'vitest';
import { derive } from '../derive/derive';
import { createComponent } from '../edit/actions';
import { pinHeader, resistorAxial, terminalBlock } from '../library/builtin';
import { type BoardDocument, createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import type { GridPos, Rotation } from '../model/grid';
import { pinGroups } from './connectivity';
import { searchPlacements } from './placement';
import { planPieces } from './split';

const pos = (col: number, row: number): GridPos => ({ col, row });
const empty = createEmptyDocument({
  cols: 20,
  rows: 14,
  type: 'stripboard',
  stripDirection: 'horizontal',
});
const none: ReadonlySet<string> = new Set();

function counter() {
  let n = 0;
  return () => `n${++n}`;
}

function place(
  doc: BoardDocument,
  def: FootprintDef,
  id: string,
  at: GridPos,
  opts: { rotation?: Rotation; pins?: number } = {},
): BoardDocument {
  const c = createComponent(doc, def, {
    id,
    position: at,
    rotation: opts.rotation ?? 0,
    ...(opts.pins === undefined ? {} : { params: { pins: opts.pins } }),
  });
  return { ...doc, components: [...doc.components, c] };
}

const netSizes = (doc: BoardDocument) =>
  derive(doc)
    .nets.filter((n) => n.pins.length > 0)
    .map((n) => n.pins.length)
    .sort((a, b) => a - b);

describe('planPieces', () => {
  it('splits a header into single pins and puts it back together unchanged', () => {
    const doc = place(empty, pinHeader, 'j1', pos(3, 2), { pins: 4 });
    const plan = planPieces(doc, pinGroups(derive(doc)), none, true);
    expect(plan.components).toHaveLength(4);
    const back = plan.normalize(plan.components);
    expect(back.components).toEqual(doc.components);
    expect(back.groups).toEqual(pinGroups(derive(doc)));
    expect([back.extra, back.split]).toEqual([0, 0]);
  });

  it('puts a rotated header back together unchanged', () => {
    for (const rotation of [90, 180, 270] as const) {
      const doc = place(empty, pinHeader, 'j1', pos(8, 6), { pins: 5, rotation });
      const plan = planPieces(doc, pinGroups(derive(doc)), none, true);
      expect(plan.normalize(plan.components).components, `rotation ${rotation}`).toEqual(
        doc.components,
      );
    }
  });

  it('builds separate parts from pieces that are moved apart', () => {
    const doc = place(empty, pinHeader, 'j1', pos(3, 2), { pins: 4 });
    const plan = planPieces(doc, pinGroups(derive(doc)), none, true);
    const moved = plan.components.map((c, i) => (i === 3 ? { ...c, position: pos(12, 9) } : c));
    const built = plan.normalize(moved);
    expect(built.components.map((c) => [c.id, c.designator, c.pins.length])).toEqual([
      ['j1~0', 'J1a', 3],
      ['j1~3', 'J1b', 1],
    ]);
    expect([built.extra, built.split]).toEqual([1, 1]);
    // Every pin is still in a group of its own, now named after the new parts.
    expect(built.groups.flat().map((p) => `${p.componentId}.${p.pinId}`)).toEqual([
      'j1~0.1',
      'j1~0.2',
      'j1~0.3',
      'j1~3.1',
    ]);
  });

  it('keeps terminal blocks in pieces of at least two pins', () => {
    const doc = place(empty, terminalBlock, 'j2', pos(3, 2), { pins: 5 });
    const plan = planPieces(doc, pinGroups(derive(doc)), none, true);
    expect(plan.components.map((c) => c.pins.length)).toEqual([2, 3]);
    expect(plan.normalize(plan.components).components).toEqual(doc.components);
  });

  it('leaves everything alone when off, locked, or not splittable', () => {
    const withHeader = place(empty, pinHeader, 'j1', pos(3, 2), { pins: 4 });
    const doc = place(withHeader, resistorAxial, 'r1', pos(9, 2));
    const groups = pinGroups(derive(doc));
    expect(planPieces(doc, groups, none, false).components).toBe(doc.components);
    expect(planPieces(doc, groups, new Set(['j1']), true).components).toHaveLength(2);
    const lone = place(empty, pinHeader, 'j3', pos(3, 2), { pins: 1 });
    expect(planPieces(lone, groups, none, true).components).toBe(lone.components);
  });
});

describe('searchPlacements with splitConnectors', () => {
  function circuit(): BoardDocument {
    let doc = place(empty, pinHeader, 'j1', pos(1, 1), { pins: 4 });
    doc = place(doc, resistorAxial, 'r1', pos(12, 3));
    doc = place(doc, resistorAxial, 'r2', pos(16, 8));
    // Connect header pins to the resistors, each pin to a different strip.
    return {
      ...doc,
      cuts: [
        { id: 'k1', kind: 'gap', at: pos(1, 1) },
        { id: 'k2', kind: 'gap', at: pos(1, 2) },
        { id: 'k3', kind: 'gap', at: pos(1, 3) },
      ],
      wires: [
        { id: 'w1', from: pos(2, 1), to: pos(11, 3), side: 'top' },
        { id: 'w2', from: pos(2, 3), to: pos(15, 8), side: 'top' },
      ],
    };
  }

  it('keeps the circuit, whatever it does with the connector', () => {
    const doc = circuit();
    for (const boardSize of ['shrink', 'grow'] as const) {
      const variants = searchPlacements(doc, {
        newId: counter(),
        iterations: 250,
        splitConnectors: true,
        boardSize,
      });
      for (const v of variants) {
        expect(netSizes(v.doc), boardSize).toEqual(netSizes(doc));
        expect(v.doc.components.flatMap((c) => c.pins).length, boardSize).toBe(
          doc.components.flatMap((c) => c.pins).length,
        );
        const designators = v.doc.components.map((c) => c.designator);
        expect(new Set(designators).size, boardSize).toBe(designators.length);
      }
    }
  });

  it('never splits without the option', () => {
    const variants = searchPlacements(circuit(), { newId: counter(), iterations: 200 });
    for (const v of variants) {
      expect(v.split).toBe(0);
      expect(v.doc.components.map((c) => c.id)).toEqual(['j1', 'r1', 'r2']);
    }
  });
});
