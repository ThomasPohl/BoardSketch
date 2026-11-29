import type { KeyValueStorage } from './autosave';

/*
 * Progress of the assembly mode: the keys of the steps already done, kept in
 * the browser per document (identified by its creation time, which is stored
 * in the file and survives renaming and saving).
 */

const PREFIX = 'boardsketch.assembly.';

export const progressKey = (documentCreated: string) => `${PREFIX}${documentCreated}`;

export function readProgress(storage: KeyValueStorage, documentCreated: string): Set<string> {
  try {
    const raw: unknown = JSON.parse(storage.getItem(progressKey(documentCreated)) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeProgress(
  storage: KeyValueStorage,
  documentCreated: string,
  done: ReadonlySet<string>,
): void {
  try {
    storage.setItem(progressKey(documentCreated), JSON.stringify([...done]));
  } catch {
    // Storage disabled or full: progress lasts until the page is reloaded.
  }
}
