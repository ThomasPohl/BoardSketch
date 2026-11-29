import { type GridPos, type Side, samePos } from '@board-sketch/core';
import { createStore, useStore } from 'zustand';

export interface UiState {
  /** Hole under the pointer. */
  readonly hover: GridPos | null;
  /** Hole whose net is pinned by a click, independent of the pointer. */
  readonly pinned: GridPos | null;
  /** `bottom` shows the copper side, mirrored left–right. */
  readonly view: Side;

  setHover(pos: GridPos | null): void;
  setPinned(pos: GridPos | null): void;
  setView(view: Side): void;
}

const same = (a: GridPos | null, b: GridPos | null) => a === b || (!!a && !!b && samePos(a, b));

export const uiStore = createStore<UiState>()((set, get) => ({
  hover: null,
  pinned: null,
  view: 'top',
  setHover(hover) {
    if (!same(hover, get().hover)) {
      set({ hover });
    }
  },
  setPinned(pinned) {
    if (!same(pinned, get().pinned)) {
      set({ pinned });
    }
  },
  setView(view) {
    set({ view });
  },
}));

export function useUiStore<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}
