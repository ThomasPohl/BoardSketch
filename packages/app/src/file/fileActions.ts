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
import { fileStore } from './fileStore';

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
  file: { fileName: string | null; title?: string | undefined; created?: string; saved: boolean },
) {
  documentStore.getState().reset(doc);
  fileStore.getState().setFile({
    fileName: file.fileName,
    title: file.title,
    created: file.created || new Date().toISOString(),
    savedDocument: file.saved ? doc : null,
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
  const blob = new Blob([text], { type });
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

/** Downloads the document as a file. */
export function saveFile(defaultName: string) {
  const { fileName } = fileStore.getState();
  const name = fileName ?? `${defaultName}${FILE_EXTENSION}`;
  downloadText(name, currentFileText(), 'application/json');
  fileStore.getState().markSaved(name, present());
  fileStore.getState().setNotice({ kind: 'saved', name });
}

/** Loads a file chosen by the user; problems are reported as a notice. */
export async function openFile(file: File, confirmDiscard: () => boolean): Promise<void> {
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
  load(doc, { fileName: file.name, title: meta.title, created: meta.created, saved: true });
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
  return true;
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
    if (s.fileName !== prev.fileName || s.savedDocument !== prev.savedDocument) {
      schedule();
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
