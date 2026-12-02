import { newCustomFootprint } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { draftBounds, shapeAt, shapeFromDrag, snapHalf } from './footprintDraft';

describe('footprint draft', () => {
  it('snaps to half holes', () => {
    expect(snapHalf(1.2)).toBe(1);
    expect(snapHalf(1.3)).toBe(1.5);
    expect(snapHalf(-0.2)).toBe(0);
  });

  it('draws rectangles in any drag direction', () => {
    expect(shapeFromDrag('rect', { x: 3.1, y: 2 }, { x: -0.6, y: -0.4 }, 'body')).toEqual({
      kind: 'rect',
      x: -0.5,
      y: -0.5,
      w: 3.5,
      h: 2.5,
    });
    expect(shapeFromDrag('rect', { x: 0, y: 0 }, { x: 2, y: 2 }, 'outline')).toMatchObject({
      style: 'outline',
    });
    expect(shapeFromDrag('rect', { x: 0, y: 0 }, { x: 2, y: 0.1 }, 'body')).toBeNull();
  });

  it('draws circles from the centre and lines between the ends', () => {
    expect(shapeFromDrag('circle', { x: 1, y: 1 }, { x: 2.4, y: 1 }, 'mark')).toEqual({
      kind: 'circle',
      cx: 1,
      cy: 1,
      r: 1.5,
      style: 'mark',
    });
    expect(shapeFromDrag('line', { x: 0, y: 0 }, { x: 0, y: 3 }, 'body')).toEqual({
      kind: 'line',
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 3,
    });
    expect(shapeFromDrag('line', { x: 0, y: 0 }, { x: 0.1, y: 0 }, 'body')).toBeNull();
    expect(shapeFromDrag('pin', { x: 0, y: 0 }, { x: 3, y: 3 }, 'body')).toBeNull();
  });

  it('finds the topmost shape under a point', () => {
    const body = [
      { kind: 'rect' as const, x: 0, y: 0, w: 4, h: 4 },
      { kind: 'circle' as const, cx: 2, cy: 2, r: 1 },
      { kind: 'line' as const, x1: 0, y1: 6, x2: 4, y2: 6 },
    ];
    expect(shapeAt(body, { x: 2, y: 2 })).toBe(1);
    expect(shapeAt(body, { x: 0.5, y: 0.5 })).toBe(0);
    expect(shapeAt(body, { x: 2, y: 6.1 })).toBe(2);
    expect(shapeAt(body, { x: 8, y: 8 })).toBe(-1);
  });

  it('shows the whole footprint with room around it', () => {
    const fp = newCustomFootprint('x', 'Test');
    expect(draftBounds(fp)).toEqual({ x: -5.5, y: -5.5, w: 17, h: 17 });
    const wide = { ...fp, body: [{ kind: 'rect' as const, x: -1, y: -1, w: 20, h: 2 }] };
    expect(draftBounds(wide).w).toBe(27);
  });
});
