import {
  createEmptyDocument,
  holeLabel,
  netAt,
  type Side,
  type StripDirection,
  setBoard,
} from '@board-sketch/core';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BoardView } from './board/BoardView';
import { createDemoBoard } from './demo/demoBoard';
import { LANGUAGES } from './i18n';
import { useDerived } from './store/derived';
import {
  DEFAULT_BOARD,
  documentStore,
  useCanRedo,
  useCanUndo,
  useDocument,
} from './store/documentStore';
import { uiStore, useUiStore } from './store/uiStore';

// Until files and placing tools exist, start with the example layout.
documentStore.getState().reset(createDemoBoard());

const isTextInput = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextInput(e.target)) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        documentStore.getState().undo();
      } else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        documentStore.getState().redo();
      } else if (e.key === 'Escape') {
        uiStore.getState().setPinned(null);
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

  const hole = pinned ?? hover;
  const net = hole ? netAt(model, hole) : undefined;
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const pins = (net?.pins ?? [])
    .map((p) => `${designators.get(p.componentId) ?? '?'}.${p.pinId}`)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  let netText = t('status.noHole');
  if (hole) {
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

export function App() {
  const { t, i18n } = useTranslation();
  const doc = useDocument();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  useKeyboardShortcuts();

  const { apply, undo, redo, reset } = documentStore.getState();
  const loadDocument = (next: typeof doc) => {
    reset(next);
    uiStore.getState().setPinned(null);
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
          aria-label={t('board.stripDirection.label')}
          value={doc.board.stripDirection}
          onChange={(e) =>
            apply((d) =>
              setBoard(d, { ...d.board, stripDirection: e.target.value as StripDirection }),
            )
          }
        >
          <option value="horizontal">{t('board.stripDirection.horizontal')}</option>
          <option value="vertical">{t('board.stripDirection.vertical')}</option>
        </select>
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

      <main className="canvas">
        <BoardView title={t('board.title')} />
      </main>

      <StatusBar />
    </div>
  );
}
