import { createFile, parseFile, serializeFile } from '@board-sketch/core';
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

  it('round-trips arbitrary titles and values', async () => {
    // Deterministic pseudo-random strings, including non-ASCII characters and emoji.
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const char = () => {
      if (random() < 0.7) {
        return String.fromCodePoint(32 + Math.floor(random() * 95));
      }
      const code = Math.floor(random() * 0x1f600);
      // Lone surrogates are not valid text.
      return String.fromCodePoint(code >= 0xd800 && code < 0xe000 ? code + 0x800 : code);
    };
    const text = () => Array.from({ length: Math.floor(random() * 20) }, char).join('');
    for (let run = 0; run < 30; run++) {
      const doc = createDemoBoard();
      const value = text();
      const components = doc.components.map((c, i) => (i === 0 ? { ...c, value } : c));
      const file = createFile({ ...doc, components }, { ...meta, title: text() });
      const result = await decodeShare(await encodeShare(file));
      // Decoding validates like opening a file, so compare with a parsed copy.
      expect(result).toEqual(parseFile(serializeFile(file)));
    }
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

  it('stops decompressing a link that inflates beyond the limit', async () => {
    const file = createFile(createDemoBoard(), { ...meta, title: ' '.repeat(100_000) });
    const encoded = await encodeShare(file);
    expect(await decodeShare(encoded, 50_000)).toEqual({ ok: false, error: { kind: 'too-large' } });
    expect((await decodeShare(encoded)).ok).toBe(true);
  });
});
