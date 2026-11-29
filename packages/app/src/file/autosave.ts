import { type BoardDocument, type BoardSketchFile, parseFile } from '@board-sketch/core';

export const AUTOSAVE_KEY = 'boardsketch.autosave';

/** Minimal `Storage` interface, so tests can pass a plain object. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** What is kept in the browser between visits. */
export interface AutosaveEntry {
  readonly file: BoardSketchFile;
  /** Name of the file it was opened from or saved to, if any. */
  readonly fileName: string | null;
  /** Whether this exact state was saved to (or opened from) a file. */
  readonly savedToFile: boolean;
}

/** The entry wraps a complete file, so it is validated like any file on reading. */
export function writeAutosave(storage: KeyValueStorage, entry: AutosaveEntry): boolean {
  try {
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(entry));
    return true;
  } catch {
    // Quota exceeded or storage disabled (e.g. private mode): keep working without it.
    return false;
  }
}

export function readAutosave(storage: KeyValueStorage): AutosaveEntry | null {
  let text: string | null;
  try {
    text = storage.getItem(AUTOSAVE_KEY);
  } catch {
    return null;
  }
  if (!text) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const { file, fileName, savedToFile } = raw as Record<string, unknown>;
  const parsed = parseFile(JSON.stringify(file));
  if (!parsed.ok) {
    return null;
  }
  return {
    file: parsed.file,
    fileName: typeof fileName === 'string' ? fileName : null,
    savedToFile: savedToFile === true,
  };
}

/** Whether a document contains anything worth keeping. */
export const hasContent = (doc: BoardDocument): boolean =>
  doc.components.length > 0 || doc.wires.length > 0 || doc.cuts.length > 0;
