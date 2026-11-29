/*
 * File System Access API (Chromium browsers): open a file and save back to
 * the same file. Other browsers keep uploading and downloading files.
 * The API is not in TypeScript's DOM library yet, so the parts used here are
 * declared below.
 */

interface FileType {
  readonly description: string;
  readonly accept: Readonly<Record<string, readonly string[]>>;
}

interface PickerOptions {
  readonly suggestedName?: string;
  readonly types?: readonly FileType[];
}

interface FilePickers {
  showOpenFilePicker(options?: PickerOptions): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker(options?: PickerOptions): Promise<FileSystemFileHandle>;
}

/** Permission methods of a handle (not in all browsers, not in the DOM types). */
interface PermissionMethods {
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
}

/** The part of a file handle used to write a file (a test double is enough). */
export interface WritableHandle extends PermissionMethods {
  readonly name: string;
  createWritable(): Promise<{ write(text: string): Promise<void>; close(): Promise<void> }>;
}

const TYPES: readonly FileType[] = [
  { description: 'BoardSketch', accept: { 'application/json': ['.json'] } },
];

function pickers(): FilePickers | null {
  if (typeof window === 'undefined' || !('showSaveFilePicker' in window)) {
    return null;
  }
  return 'showOpenFilePicker' in window ? (window as unknown as FilePickers) : null;
}

/** Whether this browser can open files for writing and save back to them. */
export const canWriteFiles = (): boolean => pickers() !== null;

/** The user closed the picker without choosing a file. */
const cancelled = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Lets the user choose a file to open; `null` if cancelled or not supported. */
export async function pickFileToOpen(): Promise<FileSystemFileHandle | null> {
  try {
    const [handle] = (await pickers()?.showOpenFilePicker({ types: TYPES })) ?? [];
    return handle ?? null;
  } catch (e) {
    if (cancelled(e)) {
      return null;
    }
    throw e;
  }
}

/** Lets the user choose where to save; `null` if cancelled or not supported. */
export async function pickFileToSave(suggestedName: string): Promise<FileSystemFileHandle | null> {
  try {
    return (await pickers()?.showSaveFilePicker({ suggestedName, types: TYPES })) ?? null;
  } catch (e) {
    if (cancelled(e)) {
      return null;
    }
    throw e;
  }
}

/**
 * Writes `text` to the file, asking for permission first if the browser
 * requires it again (e.g. after a reload). Returns whether it was written.
 */
export async function writeToHandle(handle: WritableHandle, text: string): Promise<boolean> {
  try {
    const mode = { mode: 'readwrite' } as const;
    if (handle.queryPermission && (await handle.queryPermission(mode)) !== 'granted') {
      if (!handle.requestPermission || (await handle.requestPermission(mode)) !== 'granted') {
        return false;
      }
    }
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

// --- Remembering the handle across reloads ---------------------------------

const DB = 'boardsketch';
const STORE = 'file-handles';
const KEY = 'current';

/** Runs one request on the handle store; resolves `undefined` where IndexedDB is unavailable. */
function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T | undefined>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => resolve(undefined);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const request = run(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      } finally {
        db.close();
      }
    };
  });
}

/** Keeps the handle of the current file (or forgets it), so saving still works after a reload. */
export async function rememberHandle(handle: WritableHandle | null): Promise<void> {
  if (!canWriteFiles()) {
    return;
  }
  if (handle) {
    await withStore('readwrite', (store) => store.put(handle, KEY));
  } else {
    await withStore('readwrite', (store) => store.delete(KEY));
  }
}

/** The handle remembered by `rememberHandle`, if any. */
export async function recallHandle(): Promise<WritableHandle | null> {
  if (!canWriteFiles()) {
    return null;
  }
  const handle = await withStore<WritableHandle | undefined>('readonly', (store) => store.get(KEY));
  return typeof handle?.createWritable === 'function' ? handle : null;
}
