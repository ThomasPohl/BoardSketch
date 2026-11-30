import type { BoardDocument, FileError } from '@board-sketch/core';
import { createStore, useStore } from 'zustand';
import type { WritableHandle } from './fileAccess';

/** Short message shown above the status bar. */
export type Notice =
  | { readonly kind: 'restored' }
  | { readonly kind: 'opened'; readonly name: string }
  | { readonly kind: 'saved'; readonly name: string }
  /** Written to the opened file (File System Access API). */
  | { readonly kind: 'written'; readonly name: string }
  | { readonly kind: 'write-error'; readonly name: string }
  | { readonly kind: 'file-error'; readonly name: string; readonly error: FileError }
  | { readonly kind: 'read-error'; readonly name: string }
  | { readonly kind: 'autosave-failed' }
  | { readonly kind: 'netlist-imported'; readonly name: string }
  | { readonly kind: 'netlist-error'; readonly name: string }
  /** A new version of the offline app has been downloaded. */
  | { readonly kind: 'update-available' }
  /** `long`: the link may be too long for some chats and forums. */
  | { readonly kind: 'link-copied'; readonly long: boolean }
  | { readonly kind: 'link-opened'; readonly name: string }
  /** A column or row could not be inserted or deleted; `parts`: designators in the way. */
  | {
      readonly kind: 'line-blocked';
      readonly reason: 'fixed-spacing' | 'board-size';
      readonly parts: readonly string[];
    };

export interface FileState {
  /** File name the document was opened from or last saved to. */
  readonly fileName: string | null;
  readonly title: string | undefined;
  /** ISO 8601 creation time of the document (kept across saves). */
  readonly created: string;
  /** Document as last opened from or saved to a file; `null` if never. */
  readonly savedDocument: BoardDocument | null;
  /** The opened file, where the browser lets us write back to it. */
  readonly handle: WritableHandle | null;
  readonly notice: Notice | null;

  setFile(file: {
    fileName: string | null;
    title: string | undefined;
    created: string;
    savedDocument: BoardDocument | null;
    handle?: WritableHandle | null;
  }): void;
  /** Records a save; `handle` replaces the opened file if given. */
  markSaved(fileName: string, doc: BoardDocument, handle?: WritableHandle): void;
  setHandle(handle: WritableHandle | null): void;
  setNotice(notice: Notice | null): void;
}

export const fileStore = createStore<FileState>()((set) => ({
  fileName: null,
  title: undefined,
  created: new Date().toISOString(),
  savedDocument: null,
  handle: null,
  notice: null,

  setFile: (file) => set({ ...file, handle: file.handle ?? null }),
  markSaved: (fileName, savedDocument, handle) =>
    set(handle ? { fileName, savedDocument, handle } : { fileName, savedDocument }),
  setHandle: (handle) => set({ handle }),
  setNotice: (notice) => set({ notice }),
}));

export function useFileStore<T>(selector: (state: FileState) => T): T {
  return useStore(fileStore, selector);
}
