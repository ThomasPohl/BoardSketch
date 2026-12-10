import {
  copyItems,
  isFragmentEmpty,
  isSelectionEmpty,
  moveItems,
  type Rotation,
  removeItems,
  rotateFragment,
  rotateItems,
  selectAll,
  takesSolderBlobs,
} from '@board-sketch/core';
import type { DocumentState } from '../store/documentStore';
import type { UiState } from '../store/uiStore';
import { fitView, zoomBy } from './zoom';

/** The parts of a keyboard event that decide which shortcut applies. */
export interface KeyPress {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** File commands; they need the UI (dialogs, translated names), so the app passes them in. */
export interface FileCommands {
  save(): void;
  saveAs(): void;
  open(): void;
}

export interface ShortcutContext {
  readonly doc: DocumentState;
  readonly ui: UiState;
  readonly files: FileCommands;
}

/** Rows of the shortcut table; the help dialog translates them by this id. */
export type ShortcutHelpId =
  | 'view'
  | 'tools'
  | 'rotate'
  | 'edit'
  | 'selectAll'
  | 'duplicate'
  | 'undo'
  | 'files'
  | 'saveAs'
  | 'zoom'
  | 'escape'
  | 'help';

/** A row of the shortcut table in the README and the help dialog. */
export interface ShortcutHelp {
  readonly id: ShortcutHelpId;
  /** English keys and action, as in the README. */
  readonly keys: string;
  readonly action: string;
}

export interface Shortcut {
  /** `KeyboardEvent.key` values, lower case for letters. */
  readonly keys: readonly string[];
  /** Ctrl (or Cmd on macOS) must be held; without it no modifier may be held. */
  readonly mod?: true;
  /** Whether Shift must (true) or must not (false) be held; either if unset. */
  readonly shift?: boolean;
  /** Only while the board is shown; the schematic handles these keys itself. */
  readonly boardOnly?: true;
  /** Also works while typing in a text field or with a dialog open. */
  readonly anywhere?: true;
  /** Row in the shortcut table; several shortcuts can share one. */
  readonly help: ShortcutHelp;
  /** Runs the command; returns whether it did something (the browser default is then prevented). */
  readonly run: (ctx: ShortcutContext) => boolean;
  /** Whether to keep the browser's own handling of the key even when `run` acted. */
  readonly keepDefault?: true;
}

const HELP = {
  view: { id: 'view', keys: 'S', action: 'Switch between board and schematic' },
  tools: { id: 'tools', keys: 'V / C / W / B', action: 'Select / cut / wire / solder blob tool' },
  rotate: { id: 'rotate', keys: 'R', action: 'Rotate selection (or the part being placed)' },
  edit: { id: 'edit', keys: 'Del, arrow keys', action: 'Delete, move selection' },
  selectAll: { id: 'selectAll', keys: 'Ctrl+A', action: 'Select all' },
  duplicate: { id: 'duplicate', keys: 'Ctrl+D', action: 'Duplicate selection' },
  undo: { id: 'undo', keys: 'Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y', action: 'Undo, redo' },
  files: { id: 'files', keys: 'Ctrl+S, Ctrl+O', action: 'Save, open' },
  saveAs: {
    id: 'saveAs',
    keys: 'Ctrl+Shift+S',
    action: 'Save to a new file (where the browser supports it)',
  },
  zoom: { id: 'zoom', keys: '+ / − / 0', action: 'Zoom in, out, fit board' },
  escape: {
    id: 'escape',
    keys: 'Esc',
    action: 'Back to select tool, clear selection, release pinned net',
  },
  help: { id: 'help', keys: '?', action: 'Show keyboard shortcuts' },
} as const satisfies { [K in ShortcutHelpId]: ShortcutHelp & { id: K } };

const done = (action: () => void) => {
  action();
  return true;
};

/** Runs `action` on the selection, if there is one. */
const withSelection = ({ doc }: ShortcutContext, action: () => void) =>
  !isSelectionEmpty(doc.selection) && done(action);

function rotate({ doc, ui }: ShortcutContext): boolean {
  if (ui.tool === 'place') {
    ui.setPlaceRotation(((ui.placeRotation + 90) % 360) as Rotation);
  } else if (ui.tool === 'paste' && ui.pasteFragment) {
    ui.startPasting(rotateFragment(ui.pasteFragment));
  } else if (!isSelectionEmpty(doc.selection)) {
    doc.apply((d) => rotateItems(d, doc.selection));
  }
  return true;
}

function cancel({ doc, ui }: ShortcutContext): boolean {
  if (ui.tool !== 'select') {
    ui.setTool('select');
  } else if (!isSelectionEmpty(doc.selection)) {
    doc.select({ components: [], wires: [], cuts: [] });
  } else {
    ui.setPinned(null);
  }
  return true;
}

/** Duplicate: paste a copy of the selection without touching the clipboard. */
function duplicate({ doc, ui }: ShortcutContext): boolean {
  const fragment = copyItems(doc.history.present, doc.selection);
  if (!isFragmentEmpty(fragment)) {
    ui.startPasting(fragment);
  }
  return true;
}

function moveSelection(step: { col: number; row: number }) {
  return (c: ShortcutContext) =>
    withSelection(c, () => c.doc.apply((d) => moveItems(d, c.doc.selection, step)));
}

const deleteSelection = (c: ShortcutContext): boolean =>
  withSelection(c, () => c.doc.apply((d) => removeItems(d, c.doc.selection)));

const switchView = ({ ui }: ShortcutContext): boolean =>
  done(() => ui.setMainView(ui.mainView === 'board' ? 'schematic' : 'board'));

function pickTool(tool: 'select' | 'cut' | 'wire') {
  return ({ ui }: ShortcutContext) => done(() => ui.setTool(tool));
}

/** Solder blob tool; breadboards are not soldered, so there the key does nothing. */
const pickBlobTool = ({ doc, ui }: ShortcutContext): boolean =>
  takesSolderBlobs(doc.history.present.board) && done(() => ui.setTool('blob'));

/** All keyboard shortcuts; the first one that matches a key press runs. */
export const SHORTCUTS: readonly Shortcut[] = [
  // Files
  {
    keys: ['s'],
    mod: true,
    shift: false,
    anywhere: true,
    help: HELP.files,
    run: (c) => done(c.files.save),
  },
  {
    keys: ['o'],
    mod: true,
    anywhere: true,
    help: HELP.files,
    run: (c) => done(c.files.open),
  },
  {
    keys: ['s'],
    mod: true,
    shift: true,
    anywhere: true,
    help: HELP.saveAs,
    run: (c) => done(c.files.saveAs),
  },
  // Editing
  {
    keys: ['z'],
    mod: true,
    shift: false,
    help: HELP.undo,
    run: ({ doc }) => done(doc.undo),
  },
  {
    keys: ['z'],
    mod: true,
    shift: true,
    help: HELP.undo,
    run: ({ doc }) => done(doc.redo),
  },
  {
    keys: ['y'],
    mod: true,
    help: HELP.undo,
    run: ({ doc }) => done(doc.redo),
  },
  {
    keys: ['a'],
    mod: true,
    help: HELP.selectAll,
    run: ({ doc }) => done(() => doc.select(selectAll(doc.history.present))),
  },
  {
    keys: ['d'],
    mod: true,
    boardOnly: true,
    help: HELP.duplicate,
    run: duplicate,
  },
  {
    keys: ['delete', 'backspace'],
    help: HELP.edit,
    run: deleteSelection,
  },
  { keys: ['arrowleft'], help: HELP.edit, run: moveSelection({ col: -1, row: 0 }) },
  { keys: ['arrowright'], help: HELP.edit, run: moveSelection({ col: 1, row: 0 }) },
  { keys: ['arrowup'], help: HELP.edit, run: moveSelection({ col: 0, row: -1 }) },
  { keys: ['arrowdown'], help: HELP.edit, run: moveSelection({ col: 0, row: 1 }) },
  {
    keys: ['r'],
    help: HELP.rotate,
    keepDefault: true,
    run: rotate,
  },
  // Views and tools
  {
    keys: ['s'],
    help: HELP.view,
    keepDefault: true,
    run: switchView,
  },
  { keys: ['v'], boardOnly: true, help: HELP.tools, keepDefault: true, run: pickTool('select') },
  { keys: ['c'], boardOnly: true, help: HELP.tools, keepDefault: true, run: pickTool('cut') },
  { keys: ['w'], boardOnly: true, help: HELP.tools, keepDefault: true, run: pickTool('wire') },
  { keys: ['b'], boardOnly: true, help: HELP.tools, keepDefault: true, run: pickBlobTool },
  {
    keys: ['+', '='],
    boardOnly: true,
    help: HELP.zoom,
    keepDefault: true,
    run: () => done(() => zoomBy(1.25)),
  },
  {
    keys: ['-'],
    boardOnly: true,
    help: HELP.zoom,
    keepDefault: true,
    run: () => done(() => zoomBy(0.8)),
  },
  {
    keys: ['0'],
    boardOnly: true,
    help: HELP.zoom,
    keepDefault: true,
    run: () => done(fitView),
  },
  {
    keys: ['escape'],
    help: HELP.escape,
    keepDefault: true,
    run: cancel,
  },
  // Help
  {
    keys: ['?'],
    help: HELP.help,
    run: ({ ui }) => done(() => ui.setShortcutHelp(true)),
  },
];

/**
 * The shortcut for a key press, if any. `blocked` is true while typing in a
 * text field or with a dialog open: then only shortcuts marked `anywhere` apply.
 */
export function findShortcut(
  press: KeyPress,
  mainView: UiState['mainView'],
  blocked: boolean,
): Shortcut | undefined {
  const key = press.key.toLowerCase();
  const mod = press.ctrlKey || press.metaKey;
  return SHORTCUTS.find(
    (s) =>
      s.keys.includes(key) &&
      (s.mod ? mod : !mod) &&
      !press.altKey &&
      (s.shift === undefined || s.shift === press.shiftKey) &&
      !(s.boardOnly && mainView !== 'board') &&
      !(blocked && !s.anywhere),
  );
}

/** Rows of the shortcut table, in order, without duplicates. */
export const shortcutHelp = (): ShortcutHelp[] => [...new Set(SHORTCUTS.map((s) => s.help))];
