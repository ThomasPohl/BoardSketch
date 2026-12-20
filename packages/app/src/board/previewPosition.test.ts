import { describe, expect, it } from 'vitest';
import { PREVIEW_MARGIN, previewColumn, previewTop } from './previewPosition';

describe('previewColumn', () => {
  const dialog = { left: 300, right: 900, top: 100 };

  it('puts the preview right of the dialog when it fits', () => {
    expect(previewColumn(dialog, 340, 1400)).toEqual({ left: 912, width: 340 });
  });

  it('falls back to the left of the dialog', () => {
    const wide = { left: 500, right: 1000, top: 100 };
    expect(previewColumn(wide, 340, 1200)).toEqual({ left: 500 - 12 - 340, width: 340 });
  });

  it('stays inside a narrow window', () => {
    const { left, width } = previewColumn({ left: 10, right: 310, top: 0 }, 340, 320);
    expect(width).toBe(320 - 2 * PREVIEW_MARGIN);
    expect(left).toBe(PREVIEW_MARGIN);
  });
});

describe('previewTop', () => {
  it('starts slightly above the row when there is room below', () => {
    expect(previewTop(200, 300, 1000)).toBe(180);
  });

  it('moves up so that the whole preview stays inside the window', () => {
    // Two stacked images are much taller than wide: the old estimate (height = width) failed here.
    const top = previewTop(700, 560, 900);
    expect(top).toBe(900 - PREVIEW_MARGIN - 560);
    expect(top + 560).toBeLessThanOrEqual(900 - PREVIEW_MARGIN);
  });

  it('never goes above the top margin', () => {
    expect(previewTop(-50, 200, 900)).toBe(PREVIEW_MARGIN);
    expect(previewTop(400, 2000, 900)).toBe(PREVIEW_MARGIN);
  });
});
