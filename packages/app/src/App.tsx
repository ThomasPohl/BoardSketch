import { type BoardDocument, createEmptyDocument } from '@board-sketch/core';
import { Keyboard, Link2, Redo2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AssemblyPanel } from './board/AssemblyPanel';
import { BoardView } from './board/BoardView';
import { LayoutHints } from './board/LayoutHints';
import { captureReference, ReferenceCheckPanel, useNetlistImport } from './board/ReferenceCheck';
import { FileName } from './components/FileName';
import { MainViewSwitch } from './components/MainViewSwitch';
import { Menu, type MenuItem } from './components/Menu';
import { OutputMenu } from './components/OutputMenu';
import { ShortcutHelpDialog } from './components/ShortcutHelp';
import { StatusBar } from './components/StatusBar';
import { BoardRail, CanvasOptions, SchematicRail } from './components/ToolRail';
import { createDemoBoard } from './demo/demoBoard';
import { canWriteFiles } from './file/fileAccess';
import { copyShareLink, replaceDocument } from './file/fileActions';
import { NoticeBar } from './file/NoticeBar';
import { useClipboard } from './hooks/useClipboard';
import { useFileCommands } from './hooks/useFileCommands';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { LANGUAGES } from './i18n';
import { FootprintEditorDialog } from './panels/FootprintEditor';
import { Inspector } from './panels/Inspector';
import { PartPicker } from './panels/PartPicker';
import { SchematicView } from './schematic/SchematicView';
import {
  DEFAULT_BOARD,
  documentStore,
  useCanRedo,
  useCanUndo,
  useDocumentStore,
} from './store/documentStore';
import { uiStore, useUiStore } from './store/uiStore';

export function App() {
  const { t, i18n } = useTranslation();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const mainView = useUiStore((s) => s.mainView);
  const assembly = useUiStore((s) => s.assembly);
  const shortcutHelp = useUiStore((s) => s.shortcutHelp);
  const footprintEditor = useUiStore((s) => s.footprintEditor);
  const files = useFileCommands();
  const netlist = useNetlistImport();
  useKeyboardShortcuts(files);
  useClipboard();

  const { undo, redo } = documentStore.getState();
  const boardType = useDocumentStore((s) => s.history.present.board.type);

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
    {
      id: 'captureReference',
      label: t('reference.capture'),
      title: t('reference.captureHint'),
      onSelect: () => captureReference(() => window.confirm(t('reference.confirmReplace'))),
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
              <Undo2 aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon"
              onClick={redo}
              disabled={!canRedo}
              title={t('toolbar.redoHint')}
              aria-label={t('toolbar.redo')}
            >
              <Redo2 aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="toolbar-center">
          <MainViewSwitch />
        </div>
        <div className="toolbar-end">
          <OutputMenu />
          <button
            type="button"
            className="icon"
            title={t('share.buttonHint')}
            aria-label={t('share.button')}
            onClick={() => void copyShareLink((url) => window.prompt(t('share.copyManually'), url))}
          >
            <Link2 aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon"
            title={t('shortcuts.button')}
            aria-label={t('shortcuts.button')}
            aria-keyshortcuts="?"
            onClick={() => uiStore.getState().setShortcutHelp(true)}
          >
            <Keyboard aria-hidden="true" />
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

      {mainView === 'board' ? <BoardRail /> : <SchematicRail />}

      <main className="canvas">
        {mainView === 'board' ? (
          <>
            <BoardView title={t(`board.type.${boardType}`)} />
            {assembly && <AssemblyPanel />}
            <ReferenceCheckPanel />
            <LayoutHints />
          </>
        ) : (
          <SchematicView />
        )}
        <CanvasOptions />
        <NoticeBar />
        {files.dropping && <div className="drop-hint">{t('file.drop')}</div>}
      </main>

      <Inspector />

      <StatusBar />

      {shortcutHelp && <ShortcutHelpDialog />}
      {footprintEditor && (
        <FootprintEditorDialog key={footprintEditor.id ?? 'new'} id={footprintEditor.id} />
      )}
    </div>
  );
}
