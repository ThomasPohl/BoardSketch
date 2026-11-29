import { createFile, parseFile, serializeFile } from '@board-sketch/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createDemoBoard } from '../demo/demoBoard';
import { decodeShare, encodeShare, LONG_LINK, sharedFromHash, shareUrl } from './shareLink';

const meta = { title: 'Demo', created: '2026-01-01T00:00:00.000Z', modified: '', generator: 'x' };

describe('share links', () => {
  it('round-trips the example board losslessly', async () => {
    const file = createFile(createDemoBoard(), meta);
    const encoded = await encodeShare(file);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    const result = await decodeShare(encoded);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(serializeFile(result.file)).toBe(serializeFile(file));
    }
  });

  it('keeps the example board well below the long-link limit', async () => {
    const encoded = await encodeShare(createFile(createDemoBoard(), meta));
    expect(shareUrl('https://example.org/BoardSketch/', encoded).length).toBeLessThan(LONG_LINK);
  });

  it('round-trips arbitrary titles and values (property)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string(), fc.string(), async (title, value) => {
        const doc = createDemoBoard();
        const first = doc.components[0];
        const changed = first
          ? { ...doc, components: [{ ...first, value }, ...doc.components.slice(1)] }
          : doc;
        const file = createFile(changed, { ...meta, title });
        const result = await decodeShare(await encodeShare(file));
        // Decoding validates like opening a file, so compare with a parsed copy.
        const expected = parseFile(serializeFile(file));
        expect(result).toEqual(expected);
      }),
      { numRuns: 30 },
    );
  });

  it('reports broken links as an error instead of throwing', async () => {
    expect((await decodeShare('not*base64')).ok).toBe(false);
    expect((await decodeShare('AAAA')).ok).toBe(false);
  });

  it('builds and reads the fragment', () => {
    expect(shareUrl('https://x.org/app/#old', 'abc')).toBe('https://x.org/app/#doc=abc');
    expect(sharedFromHash('#doc=abc')).toBe('abc');
    expect(sharedFromHash('#other=1')).toBeNull();
    expect(sharedFromHash('')).toBeNull();
  });
});
