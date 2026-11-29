import { describe, expect, it } from 'vitest';
import { progressKey, readProgress, writeProgress } from './assemblyProgress';
import type { KeyValueStorage } from './autosave';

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

describe('assembly progress', () => {
  it('round-trips the done steps per document', () => {
    const storage = memoryStorage();
    writeProgress(storage, 'a', new Set(['cut:1', 'component:r1']));
    expect(readProgress(storage, 'a')).toEqual(new Set(['cut:1', 'component:r1']));
    expect(readProgress(storage, 'b')).toEqual(new Set());
  });

  it('ignores damaged entries', () => {
    const storage = memoryStorage();
    storage.data.set(progressKey('a'), '{nope');
    expect(readProgress(storage, 'a')).toEqual(new Set());
    storage.data.set(progressKey('a'), '[1, "wire:w"]');
    expect(readProgress(storage, 'a')).toEqual(new Set(['wire:w']));
  });
});
