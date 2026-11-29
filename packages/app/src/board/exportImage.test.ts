import { describe, expect, it } from 'vitest';
import { imageFileName } from './exportImage';

describe('imageFileName', () => {
  it('names the side and format', () => {
    expect(imageFileName('amp', 'top', 'svg')).toBe('amp-board-top.svg');
    expect(imageFileName('amp', 'bottom', 'png')).toBe('amp-board-bottom.png');
  });
});
