import { type BoardDocument, createEmptyDocument } from '@board-sketch/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AssemblyPanel } from './board/AssemblyPanel';
import { BoardView } from './board/BoardView';
import { LayoutHints } from './board/LayoutHints';
import { ReferenceCheckPanel, useNetlistImport } from './board/ReferenceCheck';
import { FileName } from './components/FileName';
import { MainViewSwitch } from './components/MainViewSwitch';
import { Menu, type MenuItem } from './components/Menu';
import { ShortcutHelpDialog } from './components/ShortcutHelp';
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
  const mainView = useUiStore((s) => s.mainView);
  const assembly = useUiStore((s) => s.assembly);
  const shortcutHelp = useUiStore((s) => s.shortcutHelp);
  const files = useFileCommands();
  const netlist = useNetlistImport();
  useKeyboardShortcuts(files);
  useClipboard();
  const [shoppingList, setShoppingList] = useState(false);

  const { undo, redo } = documentStore.getState();

  const replaceWith = (doc: BoardDocument) => replaceDocument(doc, files.confirmDiscard);
  const saveAs: MenuItem = {
    id: 'saveAs',
    label: t('file.saveAs'),
    title: t('file.saveAsHint'),
    shortcut: { key: 's', mod: true, shift: true },
    onSelect: files.saveAs,
  };
  const fileItems: MenuItem[] = [
    {
      id: 'new',
      label: t('toolbar.new'),
      onSelect: () => replaceWith(createEmptyDocument(DEFAULT_BOARD)),
    },
    { id: 'example', label: t('toolbar.example'), onSelect: () => replaceWith(createDemoBoard()) },
    {
      id: 'open',
      label: t('file.open'),
      title: t('file.openHint'),
      shortcut: { key: 'o', mod: true },
      onSelect: files.open,
      separated: true,
    },
    {
      id: 'save',
      label: t('file.save'),
      title: t('file.saveHint'),
      shortcut: { key: 's', mod: true },
      onSelect: files.save,
    },
    ...(canWriteFiles() ? [saveAs] : []),
    {
      id: 'netlist',
      label: t('reference.import'),
      title: t('reference.importHint'),
      onSelect: netlist.open,
      separated: true,
    },
  ];

  return (
    <div className="app">
      <header className="toolbar">
        <div className="toolbar-start">
          <h1>{t('app.title')}</h1>
          <FileName />
          <Menu label={t('toolbar.file')} items={fileItems} />
          {files.input}
          {netlist.input}
          <div className="button-group">
            <button
              type="button"
              className="icon"
              onClick={undo}
              disabled={!canUndo}
              title={t('toolbar.undoHint')}
              aria-label={t('toolbar.undo')}
            >
              ↶
            </button>
            <button
              type="button"
              className="icon"
              onClick={redo}
              disabled={!canRedo}
              title={t('toolbar.redoHint')}
              aria-label={t('toolbar.redo')}
            >
              ↷
            </button>
          </div>
        </div>
        <div className="toolbar-center">
          <MainViewSwitch />
        </div>
        <div className="toolbar-end">
          <button
            type="button"
            className={assembly ? 'active' : undefined}
            aria-pressed={assembly}
            title={t('assembly.buttonHint')}
            onClick={() => uiStore.getState().setAssembly(!assembly)}
          >
            {t('assembly.button')}
          </button>
          <button type="button" onClick={() => setShoppingList(true)} title={t('bom.buttonHint')}>
            {t('bom.button')}
          </button>
          <button
            type="button"
            title={t('share.buttonHint')}
            onClick={() => void copyShareLink((url) => window.prompt(t('share.copyManually'), url))}
          >
            {t('share.button')}
          </button>
          <button
            type="button"
            className="icon"
            title={t('shortcuts.button')}
            aria-label={t('shortcuts.button')}
            aria-keyshortcuts="?"
            onClick={() => uiStore.getState().setShortcutHelp(true)}
          >
            ?
          </button>
          <select
            className="language"
            aria-label={t('language.label')}
            title={t('language.label')}
            value={i18n.resolvedLanguage}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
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
      {shortcutHelp && <ShortcutHelpDialog />}
    </div>
  );
}
