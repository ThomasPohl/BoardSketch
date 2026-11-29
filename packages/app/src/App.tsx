import {
  copyItems,
  createEmptyDocument,
  holeLabel,
  isDualInline,
  isFragmentEmpty,
  isSelectionEmpty,
  moveItems,
  netAt,
  parseFragment,
  type Rotation,
  removeItems,
  rotateFragment,
  rotateItems,
  type Side,
  selectAll,
  serializeFragment,
} from '@board-sketch/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AssemblyPanel } from './board/AssemblyPanel';
import { BoardView } from './board/BoardView';
import { zoomAt } from './board/camera';
import { ExportImageDialog } from './board/ExportImageDialog';
import { LayoutHints } from './board/LayoutHints';
import { PrintDialog } from './board/PrintBoard';
import { ImportNetlistButton, ReferenceCheckPanel } from './board/ReferenceCheck';
import { createDemoBoard } from './demo/demoBoard';
import { hasContent } from './file/autosave';
import { canWriteFiles } from './file/fileAccess';
import {
  copyShareLink,
  MAX_PROJECT_NAME,
  openFile,
  pickAndOpenFile,
  projectName,
  renameProject,
  replaceDocument,
  saveFile,
  saveFileAs,
} from './file/fileActions';
import { useFileStore } from './file/fileStore';
import { NoticeBar } from './file/NoticeBar';
import { LANGUAGES } from './i18n';
import { footprintName } from './i18n/names';
import { Inspector } from './panels/Inspector';
import { PartPicker } from './panels/PartPicker';
import { ShoppingList } from './panels/ShoppingList';
import { SchematicView } from './schematic/SchematicView';
import { useDerived } from './store/derived';
import {
  DEFAULT_BOARD,
  documentStore,
  useCanRedo,
  useCanUndo,
  useDocument,
} from './store/documentStore';
import { type MainView, type Tool, uiStore, useUiStore } from './store/uiStore';

const isTextInput = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Board shortcuts must not act behind a modal dialog such as the shopping list. */
const isModalOpen = () => document.querySelector('dialog[open]') !== null;

/** Zooms around the centre of the visible area. */
function zoomBy(factor: number) {
  const ui = uiStore.getState();
  const { board } = documentStore.getState().history.present;
  const c = ui.camera;
  const cx = c ? c.cx : (board.cols - 1) / 2;
  const cy = c ? c.cy : (board.rows - 1) / 2;
  ui.setCamera(zoomAt(board, c, factor, cx, cy));
}

const ARROWS: Readonly<Record<string, { col: number; row: number }>> = {
  ArrowLeft: { col: -1, row: 0 },
  ArrowRight: { col: 1, row: 0 },
  ArrowUp: { col: 0, row: -1 },
  ArrowDown: { col: 0, row: 1 },
};

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextInput(e.target) || isModalOpen()) {
        return;
      }
      const doc = documentStore.getState();
      const ui = uiStore.getState();
      const { selection } = doc;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const arrow = ARROWS[e.key];

      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        doc.undo();
      } else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        doc.redo();
      } else if (mod && key === 'a') {
        e.preventDefault();
        doc.select(selectAll(doc.history.present));
      } else if (mod && key === 'd' && ui.mainView === 'board') {
        // Duplicate: paste a copy of the selection without touching the clipboard.
        e.preventDefault();
        const fragment = copyItems(doc.history.present, selection);
        if (!isFragmentEmpty(fragment)) {
          ui.startPasting(fragment);
        }
      } else if (mod || e.altKey) {
        // Leave other browser shortcuts alone.
      } else if (key === 's') {
        ui.setMainView(ui.mainView === 'board' ? 'schematic' : 'board');
      } else if (ui.mainView === 'schematic' && ['v', 'c', 'w', '+', '=', '-', '0'].includes(key)) {
        // Board tools and the board camera do not apply; the schematic handles its own zoom keys.
      } else if (key === 'v') {
        ui.setTool('select');
      } else if (key === 'c') {
        ui.setTool('cut');
      } else if (key === 'w') {
        ui.setTool('wire');
      } else if (key === 'r') {
        if (ui.tool === 'place') {
          ui.setPlaceRotation(((ui.placeRotation + 90) % 360) as Rotation);
        } else if (ui.tool === 'paste' && ui.pasteFragment) {
          ui.startPasting(rotateFragment(ui.pasteFragment));
        } else if (!isSelectionEmpty(selection)) {
          doc.apply((d) => rotateItems(d, selection));
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!isSelectionEmpty(selection)) {
          e.preventDefault();
          doc.apply((d) => removeItems(d, selection));
        }
      } else if (arrow && !isSelectionEmpty(selection)) {
        e.preventDefault();
        doc.apply((d) => moveItems(d, selection, arrow));
      } else if (key === '+' || key === '=') {
        zoomBy(1.25);
      } else if (key === '-') {
        zoomBy(0.8);
      } else if (key === '0') {
        ui.setCamera(null);
      } else if (e.key === 'Escape') {
        if (ui.tool !== 'select') {
          ui.setTool('select');
        } else if (!isSelectionEmpty(selection)) {
          doc.select({ components: [], wires: [], cuts: [] });
        } else {
          ui.setPinned(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/**
 * Copy, cut and paste through the system clipboard, so items can be pasted
 * into another tab or project. Pasting starts the paste tool: the items follow
 * the pointer until a click drops them.
 */
function useClipboard() {
  useEffect(() => {
    const blocked = (e: ClipboardEvent) =>
      isTextInput(e.target) || isModalOpen() || uiStore.getState().mainView !== 'board';
    const copy = (e: ClipboardEvent, remove: boolean) => {
      const doc = documentStore.getState();
      if (blocked(e) || isSelectionEmpty(doc.selection) || !e.clipboardData) {
        return;
      }
      e.preventDefault();
      const { selection } = doc;
      const text = serializeFragment(copyItems(doc.history.present, selection));
      e.clipboardData.setData('text/plain', text);
      if (remove) {
        doc.apply((d) => removeItems(d, selection));
      }
    };
    const onCopy = (e: ClipboardEvent) => copy(e, false);
    const onCut = (e: ClipboardEvent) => copy(e, true);
    const onPaste = (e: ClipboardEvent) => {
      if (blocked(e)) {
        return;
      }
      const fragment = parseFragment(e.clipboardData?.getData('text/plain') ?? '');
      if (fragment && !isFragmentEmpty(fragment)) {
        e.preventDefault();
        uiStore.getState().startPasting(fragment);
      }
    };
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}

function StatusBar() {
  const { t } = useTranslation();
  const doc = useDocument();
  const model = useDerived();
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const tool = useUiStore((s) => s.tool);
  const placeFootprint = useUiStore((s) => s.placeFootprint);

  const hole = pinned ?? hover;
  const net = hole ? netAt(model, hole) : undefined;
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const pins = (net?.pins ?? [])
    .map((p) => `${designators.get(p.componentId) ?? '?'}.${p.pinId}`)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  let netText = t('status.noHole');
  if (tool === 'place' && placeFootprint) {
    netText = `${t('tool.place')}: ${footprintName(t, placeFootprint)} · ${t('tool.rotateHint')}`;
  } else if (tool === 'paste') {
    netText = `${t('tool.paste')} · ${t('tool.pasteHint')}`;
  } else if (hole) {
    const where = t('status.hole', { label: holeLabel(hole) });
    const what =
      pins.length > 0 ? t('status.net', { pins: pins.join(', ') }) : t('status.netEmpty');
    netText = `${where} · ${what}${pinned ? ` ${t('status.pinned')}` : ''}`;
  }

  return (
    <footer className="statusbar">
      <span>{t('board.size', { cols: doc.board.cols, rows: doc.board.rows })}</span>
      <span className="status-net">{netText}</span>
      <span className={model.conflicts.length > 0 ? 'status-conflicts' : undefined}>
        {t('status.conflicts', { count: model.conflicts.length })}
      </span>
    </footer>
  );
}

const TOOLS: readonly Exclude<Tool, 'place' | 'paste'>[] = ['select', 'cut', 'wire'];

function ToolBar() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const wireSide = useUiStore((s) => s.wireSide);
  const placeFootprint = useUiStore((s) => s.placeFootprint);
  const autoCutIc = useUiStore((s) => s.autoCutIc);
  const ui = uiStore.getState();
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  return (
    <div className="tools" role="toolbar" aria-label={t('tool.label')}>
      {TOOLS.map((id) => (
        <button
          key={id}
          type="button"
          className={tool === id ? 'active' : undefined}
          aria-pressed={tool === id}
          title={t(`tool.${id}Hint`)}
          onClick={() => ui.setTool(id)}
        >
          {t(`tool.${id}`)}
        </button>
      ))}
      {tool === 'wire' && (
        <select
          aria-label={t('inspector.wireSide')}
          value={wireSide}
          onChange={(e) => ui.setWireSide(e.target.value as Side)}
        >
          <option value="top">{t('wire.top')}</option>
          <option value="bottom">{t('wire.bottom')}</option>
        </select>
      )}
      {tool === 'place' && placeFootprint && isDualInline(placeFootprint) && (
        <label title={t('check.autoCutHint')}>
          <input
            type="checkbox"
            checked={autoCutIc}
            onChange={(e) => ui.setAutoCutIc(e.target.checked)}
          />{' '}
          {t('check.autoCut')}
        </label>
      )}
      <span className="divider" />
      <button
        type="button"
        title={t('tool.zoomOut')}
        aria-label={t('tool.zoomOut')}
        onClick={() => zoomBy(0.8)}
      >
        −
      </button>
      <button
        type="button"
        title={t('tool.zoomFit')}
        aria-label={t('tool.zoomFit')}
        onClick={() => ui.setCamera(null)}
      >
        ⤢
      </button>
      <button
        type="button"
        title={t('tool.zoomIn')}
        aria-label={t('tool.zoomIn')}
        onClick={() => zoomBy(1.25)}
      >
        +
      </button>
      <span className="divider" />
      <ImportNetlistButton />
      <button type="button" title={t('export.buttonHint')} onClick={() => setExporting(true)}>
        {t('export.button')}
      </button>
      <button type="button" title={t('print.buttonHint')} onClick={() => setPrinting(true)}>
        {t('print.button')}
      </button>
      {exporting && <ExportImageDialog onClose={() => setExporting(false)} />}
      {printing && <PrintDialog onClose={() => setPrinting(false)} />}
    </div>
  );
}

const MAIN_VIEWS: readonly MainView[] = ['board', 'schematic'];

/** Switches the main area between board and schematic (S). */
function MainViewSwitch() {
  const { t } = useTranslation();
  const mainView = useUiStore((s) => s.mainView);
  return (
    <fieldset className="segmented" aria-label={t('mainView.label')}>
      {MAIN_VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          className={mainView === v ? 'active' : undefined}
          aria-pressed={mainView === v}
          title={t('mainView.hint')}
          onClick={() => uiStore.getState().setMainView(v)}
        >
          {t(`mainView.${v}`)}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * Project name with a marker for unsaved changes; also used as the window title.
 * A click turns it into a text field to rename the project (Enter or leaving the
 * field applies, Escape cancels).
 */
function FileName() {
  const { t } = useTranslation();
  const fileName = useFileStore((s) => s.fileName);
  const title = useFileStore((s) => s.title);
  const saved = useFileStore((s) => s.savedDocument);
  const doc = useDocument();
  const current = projectName({ title, fileName });
  const name = current ?? t('file.untitled');
  const dirty = saved !== doc && hasContent(doc);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Some browsers fire blur when the field is removed; apply or cancel only once.
  const finished = useRef(false);

  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${name} – BoardSketch`;
  }, [name, dirty]);

  useEffect(() => {
    if (editing) {
      finished.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const finish = (value: string | null) => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    if (value !== null) {
      renameProject(value);
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="file-name-input"
        aria-label={t('file.name')}
        defaultValue={current ?? ''}
        placeholder={t('file.untitled')}
        maxLength={MAX_PROJECT_NAME}
        onBlur={(e) => finish(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            finish(e.currentTarget.value);
          } else if (e.key === 'Escape') {
            finish(null);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className="file-name"
      title={dirty ? `${t('file.unsaved')}. ${t('file.renameHint')}` : t('file.renameHint')}
      onClick={() => setEditing(true)}
    >
      {name}
      {dirty && <span className="dirty"> •</span>}
    </button>
  );
}

/** Open and save, including Ctrl+O / Ctrl+S and dropping a file on the window. */
function useFileCommands() {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const confirmDiscard = () => window.confirm(t('file.confirmDiscard'));
  const save = () => void saveFile(t('file.defaultName'));
  const saveAs = () => void saveFileAs(t('file.defaultName'));
  const open = () => {
    void pickAndOpenFile(confirmDiscard).then((picked) => {
      if (!picked) {
        inputRef.current?.click();
      }
    });
  };

  // Handlers change with the language; keep the listeners stable and read the latest ones.
  const latest = useRef({ save, saveAs, open, confirmDiscard });
  latest.current = { save, saveAs, open, confirmDiscard };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 's' || key === 'o')) {
        e.preventDefault();
        if (key === 's' && e.shiftKey) {
          latest.current.saveAs();
        } else if (key === 's') {
          latest.current.save();
        } else {
          latest.current.open();
        }
      }
    };
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) {
        e.preventDefault();
        setDropping(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) {
        setDropping(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      setDropping(false);
      const file = e.dataTransfer?.files[0];
      if (file) {
        e.preventDefault();
        void openFile(file, latest.current.confirmDiscard);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept=".json,application/json"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) {
          void openFile(file, confirmDiscard);
        }
      }}
    />
  );
  return { save, saveAs, open, confirmDiscard, input, dropping };
}

export function App() {
  const { t, i18n } = useTranslation();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const mainView = useUiStore((s) => s.mainView);
  const assembly = useUiStore((s) => s.assembly);
  useKeyboardShortcuts();
  useClipboard();
  const files = useFileCommands();
  const [shoppingList, setShoppingList] = useState(false);

  const { undo, redo } = documentStore.getState();

  return (
    <div className="app">
      <header className="toolbar">
        <h1>{t('app.title')}</h1>
        <FileName />
        <MainViewSwitch />
        <span className="spacer" />
        <button
          type="button"
          onClick={() => replaceDocument(createEmptyDocument(DEFAULT_BOARD), files.confirmDiscard)}
        >
          {t('toolbar.new')}
        </button>
        <button type="button" onClick={files.open} title={t('file.openHint')}>
          {t('file.open')}
        </button>
        <button type="button" onClick={files.save} title={t('file.saveHint')}>
          {t('file.save')}
        </button>
        {canWriteFiles() && (
          <button type="button" onClick={files.saveAs} title={t('file.saveAsHint')}>
            {t('file.saveAs')}
          </button>
        )}
        {files.input}
        <button
          type="button"
          onClick={() => replaceDocument(createDemoBoard(), files.confirmDiscard)}
        >
          {t('toolbar.example')}
        </button>
        <button
          type="button"
          className={assembly ? 'active' : undefined}
          aria-pressed={assembly}
          title={t('assembly.buttonHint')}
          onClick={() => uiStore.getState().setAssembly(!assembly)}
        >
          {t('assembly.button')}
        </button>
        <button
          type="button"
          title={t('share.buttonHint')}
          onClick={() => void copyShareLink((url) => window.prompt(t('share.copyManually'), url))}
        >
          {t('share.button')}
        </button>
        <button type="button" onClick={() => setShoppingList(true)} title={t('bom.buttonHint')}>
          {t('bom.button')}
        </button>
        <button type="button" onClick={undo} disabled={!canUndo} title={t('toolbar.undoHint')}>
          {t('toolbar.undo')}
        </button>
        <button type="button" onClick={redo} disabled={!canRedo} title={t('toolbar.redoHint')}>
          {t('toolbar.redo')}
        </button>
        {mainView === 'board' && (
          <select
            aria-label={t('board.view.label')}
            value={view}
            onChange={(e) => setView(e.target.value as Side)}
          >
            <option value="top">{t('board.view.top')}</option>
            <option value="bottom">{t('board.view.bottom')}</option>
          </select>
        )}
        <label>
          {t('language.label')}{' '}
          <select
            value={i18n.resolvedLanguage}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <PartPicker />

      <main className="canvas">
        {mainView === 'board' ? (
          <>
            <ToolBar />
            <BoardView title={t('board.title')} />
            {assembly && <AssemblyPanel />}
            <ReferenceCheckPanel />
            <LayoutHints />
          </>
        ) : (
          <SchematicView />
        )}
        <NoticeBar />
        {files.dropping && <div className="drop-hint">{t('file.drop')}</div>}
      </main>

      <Inspector />

      <StatusBar />

      {shoppingList && <ShoppingList onClose={() => setShoppingList(false)} />}
    </div>
  );
}
