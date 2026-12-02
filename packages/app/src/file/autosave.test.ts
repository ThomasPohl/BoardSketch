import { createEmptyDocument, createFile } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { createDemoBoard } from '../demo/demoBoard';
import {
  AUTOSAVE_KEY,
  hasContent,
  type KeyValueStorage,
  readAutosave,
  writeAutosave,
} from './autosave';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const meta = { created: '2026-11-29T08:00:00.000Z', modified: '', generator: 'test' };

describe('autosave', () => {
  it('round-trips the document and file state', () => {
    const storage = memoryStorage();
    const entry = {
      file: createFile(createDemoBoard(), meta),
      fileName: 'blink.json',
      savedToFile: true,
    };
    expect(writeAutosave(storage, entry)).toBe(true);
    expect(readAutosave(storage)).toEqual(entry);
  });

  it('returns null when nothing or something broken is stored', () => {
    const storage = memoryStorage();
    expect(readAutosave(storage)).toBeNull();
    storage.data.set(AUTOSAVE_KEY, '{ broken');
    expect(readAutosave(storage)).toBeNull();
    storage.data.set(AUTOSAVE_KEY, JSON.stringify({ file: { format: 'other' } }));
    expect(readAutosave(storage)).toBeNull();
  });

  it('survives storage that throws', () => {
    const failing: KeyValueStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const entry = { file: createFile(createDemoBoard(), meta), fileName: null, savedToFile: false };
    expect(writeAutosave(failing, entry)).toBe(false);
    expect(readAutosave(failing)).toBeNull();
  });

  it('knows when a document is empty', () => {
    const empty = createEmptyDocument({
      cols: 5,
      rows: 5,
      type: 'stripboard',
      stripDirection: 'horizontal',
    });
    expect(hasContent(empty)).toBe(false);
    expect(hasContent(createDemoBoard())).toBe(true);
  });
});
