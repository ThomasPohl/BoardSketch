import {
  type BoardDocument,
  type BoardSizeMode,
  type PlacementPreset,
  type PlacementVariant,
  searchPlacements,
} from '@board-sketch/core';

/*
 * Runs one placement search off the main thread (see `PlacementSearch`).
 * One worker per preset, so the three searches run in parallel.
 */

export interface PlacementRequest {
  readonly doc: BoardDocument;
  readonly preset: PlacementPreset;
  readonly iterations: number;
  readonly locked: readonly string[];
  readonly boardSize: BoardSizeMode;
  readonly splitConnectors: boolean;
}

export type PlacementMessage =
  | { readonly type: 'progress'; readonly done: number; readonly total: number }
  | { readonly type: 'done'; readonly variants: readonly PlacementVariant[] };

// The app is compiled with the DOM typings, whose `self` is a window.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PlacementRequest>) => void) | null;
  postMessage(message: PlacementMessage): void;
};

scope.onmessage = (event) => {
  const { doc, preset, iterations, locked, boardSize, splitConnectors } = event.data;
  const variants = searchPlacements(doc, {
    newId: () => crypto.randomUUID(),
    iterations,
    presets: [preset],
    locked,
    boardSize,
    splitConnectors,
    onProgress: (done, total) => scope.postMessage({ type: 'progress', done, total }),
  });
  scope.postMessage({ type: 'done', variants });
};
