import {
  type BoardDocument,
  type BoardSketchFile,
  createFile,
  FILE_EXTENSION,
  parseFile,
  serializeFile,
} from '@board-sketch/core';
import { documentStore } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { hasContent, type KeyValueStorage, readAutosave, writeAutosave } from './autosave';
import {
  canWriteFiles,
  pickFileToOpen,
  pickFileToSave,
  recallHandle,
  rememberHandle,
  type WritableHandle,
  writeToHandle,
} from './fileAccess';
import { fileStore } from './fileStore';
import { decodeShare, encodeShare, LONG_LINK, sharedFromHash, shareUrl } from './shareLink';

export const APP_VERSION = '0.1.0';
export const GENERATOR = `BoardSketch ${APP_VERSION}`;
const AUTOSAVE_DELAY_MS = 400;

const present = () => documentStore.getState().history.present;

/** Whether the current document has changes that are not in a file. */
export function isDirty(): boolean {
  const doc = present();
  return doc !== fileStore.getState().savedDocument && hasContent(doc);
}

function resetView() {
  const ui = uiStore.getState();
  ui.setPinned(null);
  ui.setTool('select');
  ui.setCamera(null);
  ui.setSchematicCamera(null);
}

/** Replaces the document (new board, example, opened file). */
function load(
  doc: BoardDocument,
  file: {
    fileName: string | null;
    title?: string | undefined;
    created?: string;
    saved: boolean;
    handle?: WritableHandle | null;
  },
) {
  documentStore.getState().reset(doc);
  fileStore.getState().setFile({
    fileName: file.fileName,
    title: file.title,
    created: file.created || new Date().toISOString(),
    savedDocument: file.saved ? doc : null,
    handle: file.handle ?? null,
  });
  resetView();
}

/** Starts over with `doc`; asks first if unsaved work would be lost. */
export function replaceDocument(doc: BoardDocument, confirmDiscard: () => boolean): boolean {
  if (isDirty() && !confirmDiscard()) {
    return false;
  }
  // A fresh document counts as saved: there is nothing to lose yet.
  load(doc, { fileName: null, saved: true });
  fileStore.getState().setNotice(null);
  return true;
}

/** File name without the BoardSketch extension, for display. */
export function displayName(fileName: string): string {
  return fileName.endsWith(FILE_EXTENSION)
    ? fileName.slice(0, -FILE_EXTENSION.length)
    : fileName.replace(/\.json$/i, '');
}

/** Longest project name; keeps file names well below common limits. */
export const MAX_PROJECT_NAME = 100;
const UNSAFE_IN_FILE_NAMES = '\\/:*?"<>|';

/** Shown name of the project: its title, else the file name without extension. */
export function projectName(file: { title: string | undefined; fileName: string | null }) {
  return file.title ?? (file.fileName ? displayName(file.fileName) : null);
}

/** File name for a project name; characters that file systems reject become "-". */
export function fileNameFor(name: string): string {
  const safe = [...name]
    .map((c) => (c < ' ' || UNSAFE_IN_FILE_NAMES.includes(c) ? '-' : c))
    .join('')
    .trim();
  return `${safe}${FILE_EXTENSION}`;
}

/**
 * Renames the project: the title stored in the file and the name of the next
 * download. The file on disk still has the old name, so the document counts
 * as unsaved afterwards. Returns false (and changes nothing) for an empty name.
 */
export function renameProject(name: string): boolean {
  const title = name.trim().slice(0, MAX_PROJECT_NAME).trim();
  if (!title) {
    return false;
  }
  const state = fileStore.getState();
  if (title === projectName(state)) {
    return true;
  }
  state.setFile({
    fileName: fileNameFor(title),
    title,
    created: state.created,
    savedDocument: null,
  });
  return true;
}

export function currentFile(now = new Date()): BoardSketchFile {
  const { title, created } = fileStore.getState();
  const meta = {
    ...(title === undefined ? {} : { title }),
    created,
    modified: now.toISOString(),
    generator: GENERATOR,
  };
  return createFile(present(), meta);
}

export const currentFileText = (): string => serializeFile(currentFile());

/** Lets the browser download `text` as a file called `name`. */
export function downloadText(name: string, text: string, type: string) {
  downloadBlob(name, new Blob([text], { type }));
}

/** Lets the browser download binary data as a file called `name`. */
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before releasing the data.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Name for the next save: the file name, else `defaultName` with the extension. */
const nameToSave = (defaultName: string) =>
  fileStore.getState().fileName ?? `${defaultName}${FILE_EXTENSION}`;

/** Downloads the document as a file. */
export function downloadFile(defaultName: string) {
  const name = nameToSave(defaultName);
  downloadText(name, currentFileText(), 'application/json');
  fileStore.getState().markSaved(name, present());
  fileStore.getState().setNotice({ kind: 'saved', name });
}

/** Writes the document to `handle` and records the save; reports failures as a notice. */
async function writeFile(handle: WritableHandle): Promise<boolean> {
  const doc = present();
  if (!(await writeToHandle(handle, currentFileText()))) {
    fileStore.getState().setNotice({ kind: 'write-error', name: handle.name });
    return false;
  }
  fileStore.getState().markSaved(handle.name, doc, handle);
  fileStore.getState().setNotice({ kind: 'written', name: handle.name });
  return true;
}

/**
 * Saves the document: into the opened file where the browser allows it,
 * else to a file the user chooses, else as a download.
 */
export async function saveFile(defaultName: string): Promise<void> {
  const { handle } = fileStore.getState();
  if (handle) {
    await writeFile(handle);
  } else {
    await saveFileAs(defaultName);
  }
}

/** Saves the document to a new file the user chooses (or downloads it). */
export async function saveFileAs(defaultName: string): Promise<void> {
  if (!canWriteFiles()) {
    downloadFile(defaultName);
    return;
  }
  let handle: WritableHandle | null;
  try {
    handle = await pickFileToSave(nameToSave(defaultName));
  } catch {
    fileStore.getState().setNotice({ kind: 'write-error', name: nameToSave(defaultName) });
    return;
  }
  if (handle) {
    await writeFile(handle);
  }
}

/**
 * Lets the user choose a file to open with the browser's file picker, so it
 * can be saved back to later. Returns false where the browser has no such
 * picker; the caller then falls back to a file input.
 */
export async function pickAndOpenFile(confirmDiscard: () => boolean): Promise<boolean> {
  if (!canWriteFiles()) {
    return false;
  }
  let handle: FileSystemFileHandle | null;
  try {
    handle = await pickFileToOpen();
  } catch {
    // The picker is blocked (e.g. in an iframe): let the caller use a file input.
    return false;
  }
  if (!handle) {
    return true;
  }
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    fileStore.getState().setNotice({ kind: 'read-error', name: handle.name });
    return true;
  }
  await openFile(file, confirmDiscard, handle);
  return true;
}

/**
 * Loads a file chosen by the user; problems are reported as a notice.
 * `handle` lets later saves write back to the same file.
 */
export async function openFile(
  file: File,
  confirmDiscard: () => boolean,
  handle: WritableHandle | null = null,
): Promise<void> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    fileStore.getState().setNotice({ kind: 'read-error', name: file.name });
    return;
  }
  const result = parseFile(text);
  if (!result.ok) {
    fileStore.getState().setNotice({ kind: 'file-error', name: file.name, error: result.error });
    return;
  }
  if (isDirty() && !confirmDiscard()) {
    return;
  }
  const { document: doc, meta } = result.file;
  load(doc, { fileName: file.name, title: meta.title, created: meta.created, saved: true, handle });
  fileStore.getState().setNotice({ kind: 'opened', name: file.name });
}

/**
 * Restores the last session from the browser, or loads `fallback`.
 * Returns whether something was restored.
 */
export function restoreSession(storage: KeyValueStorage | null, fallback: () => BoardDocument) {
  const entry = storage ? readAutosave(storage) : null;
  if (!entry) {
    load(fallback(), { fileName: null, saved: true });
    return false;
  }
  const { document: doc, meta } = entry.file;
  load(doc, {
    fileName: entry.fileName,
    title: meta.title,
    created: meta.created,
    saved: entry.savedToFile,
  });
  if (hasContent(doc)) {
    fileStore.getState().setNotice({ kind: 'restored' });
  }
  if (entry.fileName) {
    void reattachHandle(entry.fileName);
  }
  return true;
}

/** Reconnects the remembered file after a reload, if the session still belongs to it. */
async function reattachHandle(fileName: string): Promise<void> {
  const handle = await recallHandle();
  const state = fileStore.getState();
  if (handle && handle.name === fileName && state.fileName === fileName && !state.handle) {
    state.setHandle(handle);
  }
}

/** Keeps the browser copy up to date; returns a function that stops it. */
export function startAutosave(storage: KeyValueStorage): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failed = false;

  const write = () => {
    timer = undefined;
    const { fileName, savedDocument } = fileStore.getState();
    const ok = writeAutosave(storage, {
      file: currentFile(),
      fileName,
      savedToFile: savedDocument === present(),
    });
    if (!ok && !failed) {
      fileStore.getState().setNotice({ kind: 'autosave-failed' });
    }
    failed = !ok;
  };
  const schedule = () => {
    if (timer === undefined) {
      timer = setTimeout(write, AUTOSAVE_DELAY_MS);
    }
  };
  const flush = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      write();
    }
  };

  const unsubDoc = documentStore.subscribe((s, prev) => {
    if (s.history.present !== prev.history.present) {
      schedule();
    }
  });
  const unsubFile = fileStore.subscribe((s, prev) => {
    if (
      s.fileName !== prev.fileName ||
      s.title !== prev.title ||
      s.savedDocument !== prev.savedDocument
    ) {
      schedule();
    }
    if (s.handle !== prev.handle) {
      void rememberHandle(s.handle);
    }
  });
  window.addEventListener('pagehide', flush);
  schedule();

  return () => {
    flush();
    unsubDoc();
    unsubFile();
    window.removeEventListener('pagehide', flush);
  };
}

/** Link to the current document (in the URL fragment), based on the current page address. */
export async function currentShareLink(): Promise<string> {
  return shareUrl(window.location.href, await encodeShare(currentFile()));
}

/**
 * Copies a link to the current document. Falls back to `showLink` (e.g. a
 * prompt to copy by hand) where the clipboard is not available.
 */
export async function copyShareLink(showLink: (url: string) => void): Promise<void> {
  const url = await currentShareLink();
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    showLink(url);
  }
  fileStore.getState().setNotice({ kind: 'link-copied', long: url.length > LONG_LINK });
}

/**
 * Opens a document from a share link in `hash`, if there is one. The link
 * becomes an unsaved copy: the autosaved session is only replaced after
 * `confirmDiscard` agreed (if it has unsaved work). The fragment is removed,
 * so reloading the page does not open the link again.
 */
export async function openSharedLink(
  hash: string,
  confirmDiscard: () => boolean,
  linkName: string,
): Promise<boolean> {
  const encoded = sharedFromHash(hash);
  if (!encoded) {
    return false;
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  const result = await decodeShare(encoded);
  if (!result.ok) {
    fileStore.getState().setNotice({ kind: 'file-error', name: linkName, error: result.error });
    return false;
  }
  if (isDirty() && !confirmDiscard()) {
    return false;
  }
  const { document: doc, meta } = result.file;
  load(doc, { fileName: null, title: meta.title, created: meta.created, saved: false });
  fileStore.getState().setNotice({ kind: 'link-opened', name: meta.title ?? linkName });
  return true;
}
