import {
  createEmptyDocument,
  holeLabel,
  isSelectionEmpty,
  moveItems,
  netAt,
  type Rotation,
  removeItems,
  rotateItems,
  type Side,
  selectAll,
} from '@board-sketch/core';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BoardView } from './board/BoardView';
import { zoomAt } from './board/camera';
import { createDemoBoard } from './demo/demoBoard';
import { LANGUAGES } from './i18n';
import { footprintName } from './i18n/names';
import { Inspector } from './panels/Inspector';
import { PartPicker } from './panels/PartPicker';
import { useDerived } from './store/derived';
import {
  DEFAULT_BOARD,
  documentStore,
  useCanRedo,
  useCanUndo,
  useDocument,
} from './store/documentStore';
import { type Tool, uiStore, useUiStore } from './store/uiStore';

// Until files can be opened, start with the example layout.
documentStore.getState().reset(createDemoBoard());

const isTextInput = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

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
      if (isTextInput(e.target)) {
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
      } else if (mod || e.altKey) {
        // Leave other browser shortcuts alone.
      } else if (key === 'v') {
        ui.setTool('select');
      } else if (key === 'c') {
        ui.setTool('cut');
      } else if (key === 'w') {
        ui.setTool('wire');
      } else if (key === 'r') {
        if (ui.tool === 'place') {
          ui.setPlaceRotation(((ui.placeRotation + 90) % 360) as Rotation);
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

const TOOLS: readonly Exclude<Tool, 'place'>[] = ['select', 'cut', 'wire'];

function ToolBar() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const wireSide = useUiStore((s) => s.wireSide);
  const ui = uiStore.getState();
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
    </div>
  );
}

export function App() {
  const { t, i18n } = useTranslation();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  useKeyboardShortcuts();

  const { undo, redo, reset } = documentStore.getState();
  const loadDocument = (next: ReturnType<typeof createDemoBoard>) => {
    reset(next);
    const ui = uiStore.getState();
    ui.setPinned(null);
    ui.setTool('select');
    ui.setCamera(null);
  };

  return (
    <div className="app">
      <header className="toolbar">
        <h1>{t('app.title')}</h1>
        <span className="tagline">{t('app.tagline')}</span>
        <span className="spacer" />
        <button type="button" onClick={() => loadDocument(createEmptyDocument(DEFAULT_BOARD))}>
          {t('toolbar.new')}
        </button>
        <button type="button" onClick={() => loadDocument(createDemoBoard())}>
          {t('toolbar.example')}
        </button>
        <button type="button" onClick={undo} disabled={!canUndo} title={t('toolbar.undoHint')}>
          {t('toolbar.undo')}
        </button>
        <button type="button" onClick={redo} disabled={!canRedo} title={t('toolbar.redoHint')}>
          {t('toolbar.redo')}
        </button>
        <select
          aria-label={t('board.view.label')}
          value={view}
          onChange={(e) => setView(e.target.value as Side)}
        >
          <option value="top">{t('board.view.top')}</option>
          <option value="bottom">{t('board.view.bottom')}</option>
        </select>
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
        <ToolBar />
        <BoardView title={t('board.title')} />
      </main>

      <Inspector />

      <StatusBar />
    </div>
  );
}
