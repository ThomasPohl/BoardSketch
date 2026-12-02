import {
  type Board,
  type BoardDocument,
  canRedo,
  canUndo,
  commit,
  createEmptyDocument,
  createHistory,
  EMPTY_SELECTION,
  type History,
  pruneSelection,
  redo,
  replacePresent,
  type Selection,
  undo,
} from '@board-sketch/core';
import { createStore, useStore } from 'zustand';

/** A document change, typically one of the pure actions from `@board-sketch/core`. */
export type DocumentUpdate = (doc: BoardDocument) => BoardDocument;

export interface DocumentState {
  readonly history: History<BoardDocument>;
  readonly selection: Selection;
  /** Document at the start of a running gesture (e.g. dragging), if any. */
  readonly gestureBase: BoardDocument | null;
  /** Whether the running gesture has already created its history entry. */
  readonly gestureCommitted: boolean;

  /** Applies an update as one undoable step. */
  apply(update: DocumentUpdate): void;
  /**
   * Continuous edits: `update` is always applied to the document as it was at
   * `beginGesture`. The whole gesture becomes a single undo step.
   */
  beginGesture(): void;
  updateGesture(update: DocumentUpdate): void;
  endGesture(): void;
  /** Restores the state from before the gesture. */
  cancelGesture(): void;

  undo(): void;
  redo(): void;
  select(selection: Selection): void;
  /** Replaces the document and clears the history (new or loaded file). */
  reset(doc: BoardDocument): void;
}

export const DEFAULT_BOARD: Board = {
  cols: 30,
  rows: 20,
  type: 'stripboard',
  stripDirection: 'horizontal',
};

export function createDocumentStore(initial: BoardDocument = createEmptyDocument(DEFAULT_BOARD)) {
  return createStore<DocumentState>()((set, get) => {
    /** Sets a new history and keeps the selection consistent with the document. */
    const setHistory = (history: History<BoardDocument>) => {
      if (history === get().history) {
        return;
      }
      set({ history, selection: pruneSelection(history.present, get().selection) });
    };

    return {
      history: createHistory(initial),
      selection: EMPTY_SELECTION,
      gestureBase: null,
      gestureCommitted: false,

      apply(update) {
        const { history } = get();
        setHistory(commit(history, update(history.present)));
      },

      beginGesture() {
        set({ gestureBase: get().history.present, gestureCommitted: false });
      },

      updateGesture(update) {
        const { gestureBase, gestureCommitted, history } = get();
        if (!gestureBase) {
          return;
        }
        const next = update(gestureBase);
        if (gestureCommitted) {
          setHistory(replacePresent(history, next));
        } else if (next !== history.present) {
          setHistory(commit(history, next));
          set({ gestureCommitted: true });
        }
      },

      endGesture() {
        set({ gestureBase: null, gestureCommitted: false });
      },

      cancelGesture() {
        const { gestureBase, gestureCommitted, history } = get();
        if (gestureBase && gestureCommitted) {
          setHistory(undo(history));
          set({ history: { ...get().history, future: [] } });
        }
        set({ gestureBase: null, gestureCommitted: false });
      },

      undo() {
        if (!get().gestureBase && canUndo(get().history)) {
          setHistory(undo(get().history));
        }
      },

      redo() {
        if (!get().gestureBase && canRedo(get().history)) {
          setHistory(redo(get().history));
        }
      },

      select(selection) {
        set({ selection: pruneSelection(get().history.present, selection) });
      },

      reset(doc) {
        set({
          history: createHistory(doc),
          selection: EMPTY_SELECTION,
          gestureBase: null,
          gestureCommitted: false,
        });
      },
    };
  });
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;

/** The app-wide document store. */
export const documentStore = createDocumentStore();

export function useDocumentStore<T>(selector: (state: DocumentState) => T): T {
  return useStore(documentStore, selector);
}

export const useDocument = () => useDocumentStore((s) => s.history.present);
export const useSelection = () => useDocumentStore((s) => s.selection);
export const useCanUndo = () => useDocumentStore((s) => canUndo(s.history));
export const useCanRedo = () => useDocumentStore((s) => canRedo(s.history));
