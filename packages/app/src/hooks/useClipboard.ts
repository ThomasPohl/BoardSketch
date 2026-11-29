import {
  copyItems,
  isFragmentEmpty,
  isSelectionEmpty,
  parseFragment,
  removeItems,
  serializeFragment,
} from '@board-sketch/core';
import { useEffect } from 'react';
import { documentStore } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { isModalOpen, isTextInput } from './dom';

/**
 * Copy, cut and paste through the system clipboard, so items can be pasted
 * into another tab or project. Pasting starts the paste tool: the items follow
 * the pointer until a click drops them.
 */
export function useClipboard() {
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
