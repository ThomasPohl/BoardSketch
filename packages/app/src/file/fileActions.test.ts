import { addWire, createEmptyDocument, createFile } from '@board-sketch/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoBoard } from '../demo/demoBoard';
import { documentStore } from '../store/documentStore';
import { writeAutosave } from './autosave';
import {
  currentFile,
  displayName,
  fileNameFor,
  isDirty,
  projectName,
  renameProject,
  replaceDocument,
  restoreSession,
} from './fileActions';
import { fileStore } from './fileStore';

const empty = createEmptyDocument({ cols: 10, rows: 10, stripDirection: 'horizontal' });
const meta = { created: '2026-11-29T08:00:00.000Z', modified: '', generator: 'test' };

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const wire = { id: 'w', from: { col: 1, row: 1 }, to: { col: 1, row: 4 }, side: 'top' } as const;
const edit = () => documentStore.getState().apply((d) => addWire(d, wire));

describe('file actions', () => {
  beforeEach(() => {
    replaceDocument(empty, () => true);
  });

  it('loads the fallback when nothing is stored', () => {
    const demo = createDemoBoard();
    expect(restoreSession(memoryStorage(), () => demo)).toBe(false);
    expect(documentStore.getState().history.present).toBe(demo);
    expect(isDirty()).toBe(false);
  });

  it('restores the stored session including its file name', () => {
    const storage = memoryStorage();
    const doc = createDemoBoard();
    writeAutosave(storage, {
      file: createFile(doc, { ...meta, title: 'Blinker' }),
      fileName: 'blinker.boardsketch.json',
      savedToFile: false,
    });
    expect(restoreSession(storage, () => empty)).toBe(true);
    expect(documentStore.getState().history.present).toEqual(doc);
    expect(fileStore.getState()).toMatchObject({
      fileName: 'blinker.boardsketch.json',
      title: 'Blinker',
      created: meta.created,
      notice: { kind: 'restored' },
    });
    // Not saved to a file yet, so starting over asks first.
    expect(isDirty()).toBe(true);
  });

  it('asks before discarding unsaved work', () => {
    edit();
    expect(isDirty()).toBe(true);
    expect(replaceDocument(createDemoBoard(), () => false)).toBe(false);
    expect(documentStore.getState().history.present.wires).toHaveLength(1);
    expect(replaceDocument(createDemoBoard(), () => true)).toBe(true);
    expect(isDirty()).toBe(false);
  });

  it('does not ask for an empty board', () => {
    let asked = false;
    replaceDocument(createDemoBoard(), () => {
      asked = true;
      return true;
    });
    expect(asked).toBe(false);
  });

  it('shows file names without the extension', () => {
    expect(displayName('blinker.boardsketch.json')).toBe('blinker');
    expect(displayName('old.JSON')).toBe('old');
    expect(displayName('notes')).toBe('notes');
  });

  it('prefers the title over the file name', () => {
    const fileName = 'platine.boardsketch.json';
    expect(projectName({ title: 'Thermostat', fileName })).toBe('Thermostat');
    expect(projectName({ title: undefined, fileName })).toBe('platine');
    expect(projectName({ title: undefined, fileName: null })).toBeNull();
  });

  it('makes file names from project names', () => {
    expect(fileNameFor('Thermostat')).toBe('Thermostat.boardsketch.json');
    expect(fileNameFor('a/b: c?')).toBe('a-b- c-.boardsketch.json');
  });

  it('renames the project for the file and the next download', () => {
    restoreSession(memoryStorage(), createDemoBoard);
    expect(isDirty()).toBe(false);
    expect(renameProject('  Solar thermostat  ')).toBe(true);
    expect(fileStore.getState()).toMatchObject({
      title: 'Solar thermostat',
      fileName: 'Solar thermostat.boardsketch.json',
    });
    expect(currentFile().meta.title).toBe('Solar thermostat');
    // The file on disk still has the old name.
    expect(isDirty()).toBe(true);
  });

  it('ignores empty names and unchanged names', () => {
    renameProject('Thermostat');
    const before = fileStore.getState();
    expect(renameProject('   ')).toBe(false);
    expect(renameProject('Thermostat')).toBe(true);
    expect(fileStore.getState()).toBe(before);
  });
});
