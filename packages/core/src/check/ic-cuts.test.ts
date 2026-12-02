import { describe, expect, it } from 'vitest';
import { derive, netAt } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { createComponent } from '../edit/actions';
import { dip } from '../library/builtin';
import { type Board, type BoardDocument, createEmptyDocument } from '../model/document';
import { type GridPos, ROTATIONS, type Rotation } from '../model/grid';
import { cutStripsUnderIcs, icCutPositions, icRowsShorted } from './ic-cuts';
import { checkLayout } from './layout';

const H: Board = { cols: 20, rows: 20, type: 'stripboard', stripDirection: 'horizontal' };
const V: Board = { ...H, type: 'stripboard', stripDirection: 'vertical' };

function withDip(board: Board, rotation: Rotation, pins = 8, at: GridPos = { col: 8, row: 8 }) {
  const empty = createEmptyDocument(board);
  const u1 = createComponent(empty, dip, { id: 'u1', position: at, rotation, params: { pins } });
  return { ...empty, components: [u1] };
}

function first(doc: BoardDocument) {
  const c = doc.components[0];
  if (!c) {
    throw new Error('no component');
  }
  return c;
}

let n = 0;
const ids = () => `cut${++n}`;

/** Net id of every pin of the first component. */
function pinNets(doc: BoardDocument): Map<string, number | undefined> {
  const m = derive(doc);
  return new Map(resolvePins(first(doc)).map((p) => [p.pinId, netAt(m, p.pos)?.id]));
}

describe('cutStripsUnderIcs', () => {
  it.each(ROTATIONS.flatMap((r) => [[H, r] as const, [V, r] as const]))(
    'separates opposite pins (%o, rotation %d)',
    (board: Board, rotation: Rotation) => {
      const doc = withDip(board, rotation);
      const across = (rotation % 180 === 0) === (board.stripDirection === 'horizontal');
      expect(icRowsShorted(doc)).toHaveLength(across ? 4 : 0);
      const cut = cutStripsUnderIcs(doc, ['u1'], ids);
      expect(cut.cuts).toHaveLength(across ? 4 : 0);
      expect(icRowsShorted(cut)).toHaveLength(0);
      expect(derive(cut).conflicts).toHaveLength(0);
      if (across) {
        // Every pin ends up on a net of its own.
        expect(new Set(pinNets(cut).values()).size).toBe(8);
      }
    },
  );

  it('puts the cut in the middle between the rows', () => {
    const doc = withDip(H, 0);
    expect(icCutPositions(doc, first(doc))).toContainEqual({ col: 9, row: 8 });
  });

  it('does not cut strips that are already cut', () => {
    const doc = cutStripsUnderIcs(withDip(H, 0), ['u1'], ids);
    expect(cutStripsUnderIcs(doc, ['u1'], ids)).toBe(doc);
  });

  it('respects an existing drilled hole between the rows', () => {
    const doc = withDip(H, 0);
    const drilled: BoardDocument = {
      ...doc,
      cuts: [{ id: 'd', kind: 'hole', at: { col: 10, row: 8 } }],
    };
    expect(cutStripsUnderIcs(drilled, ['u1'], ids).cuts).toHaveLength(4);
  });

  it('really splits the nets of opposite pins', () => {
    const doc = cutStripsUnderIcs(withDip(H, 0), ['u1'], ids);
    const m = derive(doc);
    // Pin 1 at (8,8), pin 8 at (11,8).
    expect(netAt(m, { col: 8, row: 8 })?.id).not.toBe(netAt(m, { col: 11, row: 8 })?.id);
  });

  it('ignores components other than DIPs', () => {
    const doc = withDip(H, 0);
    const other = { ...first(doc), id: 'x', footprint: 'pin-header' };
    expect(cutStripsUnderIcs({ ...doc, components: [other] }, ['x'], ids).cuts).toHaveLength(0);
  });
});

describe('checkLayout', () => {
  it('reports ic-rows-shorted per pin pair', () => {
    const hints = checkLayout(withDip(H, 0, 4));
    expect(hints).toEqual([
      { kind: 'ic-rows-shorted', componentId: 'u1', pinIds: ['1', '4'] },
      { kind: 'ic-rows-shorted', componentId: 'u1', pinIds: ['2', '3'] },
    ]);
  });

  it('is quiet when the strips are cut', () => {
    expect(checkLayout(cutStripsUnderIcs(withDip(V, 90), ['u1'], ids))).toHaveLength(0);
  });
});
