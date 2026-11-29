import { useEffect, useRef } from 'react';
import { type FileCommands, findShortcut } from '../commands/shortcuts';
import { documentStore } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { isModalOpen, isTextInput } from './dom';

/** Runs the shortcuts of `SHORTCUTS` on key presses anywhere in the window. */
export function useKeyboardShortcuts(files: FileCommands) {
  // File commands change with the language; keep the listener stable and read the latest ones.
  const latest = useRef(files);
  latest.current = files;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = uiStore.getState();
      const blocked = isTextInput(e.target) || isModalOpen();
      const shortcut = findShortcut(e, ui.mainView, blocked);
      if (!shortcut) {
        return;
      }
      const ctx = { doc: documentStore.getState(), ui, files: latest.current };
      if (shortcut.run(ctx) && !shortcut.keepDefault) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
