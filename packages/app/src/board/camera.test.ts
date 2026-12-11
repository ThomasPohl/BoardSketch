import type { Board } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { revealRect, viewBoxFor } from './camera';

const board: Board = { cols: 30, rows: 20, type: 'stripboard', stripDirection: 'horizontal' };
const rect = { minX: 24.5, minY: 15.5, maxX: 26.5, maxY: 16.5 };

describe('revealRect', () => {
  it('keeps the camera when the area is visible', () => {
    expect(revealRect(board, null, rect, false)).toBeNull();
    const camera = { zoom: 4, cx: 25, cy: 16 };
    expect(revealRect(board, camera, rect, false)).toBe(camera);
  });

  it('centres the area at the same zoom when it is outside the view', () => {
    expect(revealRect(board, { zoom: 4, cx: 3, cy: 3 }, rect, false)).toEqual({
      zoom: 4,
      cx: 25.5,
      cy: 16,
    });
  });

  it('mirrors the area in the copper-side view', () => {
    expect(revealRect(board, { zoom: 4, cx: 25, cy: 16 }, rect, true)).toEqual({
      zoom: 4,
      cx: 3.5,
      cy: 16,
    });
  });

  it('zooms out until a large area fits', () => {
    const wide = { minX: 0, minY: 0, maxX: 29, maxY: 1 };
    const camera = revealRect(board, { zoom: 8, cx: 3, cy: 3 }, wide, false);
    const view = camera && viewBoxFor(board, camera);
    expect(view && view.w).toBeCloseTo(29);
  });
});
