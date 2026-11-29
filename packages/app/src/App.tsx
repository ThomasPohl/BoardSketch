import { createEmptyDocument, type Side } from '@board-sketch/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AssemblyPanel } from './board/AssemblyPanel';
import { BoardView } from './board/BoardView';
import { LayoutHints } from './board/LayoutHints';
import { ReferenceCheckPanel } from './board/ReferenceCheck';
import { FileName } from './components/FileName';
import { MainViewSwitch } from './components/MainViewSwitch';
import { StatusBar } from './components/StatusBar';
import { ToolBar } from './components/ToolBar';
import { createDemoBoard } from './demo/demoBoard';
import { canWriteFiles } from './file/fileAccess';
import { copyShareLink, replaceDocument } from './file/fileActions';
import { NoticeBar } from './file/NoticeBar';
import { useClipboard } from './hooks/useClipboard';
import { useFileCommands } from './hooks/useFileCommands';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { LANGUAGES } from './i18n';
import { Inspector } from './panels/Inspector';
import { PartPicker } from './panels/PartPicker';
import { ShoppingList } from './panels/ShoppingList';
import { SchematicView } from './schematic/SchematicView';
import { DEFAULT_BOARD, documentStore, useCanRedo, useCanUndo } from './store/documentStore';
import { uiStore, useUiStore } from './store/uiStore';

export function App() {
  const { t, i18n } = useTranslation();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const mainView = useUiStore((s) => s.mainView);
  const assembly = useUiStore((s) => s.assembly);
  const files = useFileCommands();
  useKeyboardShortcuts(files);
  useClipboard();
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
