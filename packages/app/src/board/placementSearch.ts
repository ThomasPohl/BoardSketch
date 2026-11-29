import {
  type BoardDocument,
  type BoardSizeMode,
  defaultPresets,
  type PlacementVariant,
} from '@board-sketch/core';
import type { PlacementMessage, PlacementRequest } from './placementWorker';

export interface PlacementRun {
  /** Resolves with the variants of all presets, or rejects if a worker fails. */
  readonly result: Promise<PlacementVariant[]>;
  /** Stops all workers; `result` never settles afterwards. */
  cancel(): void;
}

/** Placement of a variant as a string, to drop variants that are the same. */
const placementKey = (doc: BoardDocument) =>
  doc.components.map((c) => `${c.id}@${c.position.col},${c.position.row}r${c.rotation}`).join(' ');

export interface PlacementSettings {
  /** Parts that must not move, besides those marked as fixed. */
  readonly locked: readonly string[];
  readonly iterations: number;
  readonly boardSize: BoardSizeMode;
  readonly splitConnectors: boolean;
}

/**
 * Searches for better placements, one worker per preset in parallel.
 *
 * @param onProgress share of the work done, from 0 to 1.
 */
export function runPlacementSearch(
  doc: BoardDocument,
  settings: PlacementSettings,
  onProgress: (share: number) => void,
): PlacementRun {
  const presets = defaultPresets(settings.boardSize);
  const workers: Worker[] = [];
  const progress = presets.map(() => 0);
  const results: PlacementVariant[][] = [];
  const result = new Promise<PlacementVariant[]>((resolve, reject) => {
    presets.forEach((preset, i) => {
      const worker = new Worker(new URL('./placementWorker.ts', import.meta.url), {
        type: 'module',
      });
      workers.push(worker);
      worker.onmessage = (event: MessageEvent<PlacementMessage>) => {
        const message = event.data;
        if (message.type === 'progress') {
          progress[i] = message.done / message.total;
          onProgress(progress.reduce((sum, p) => sum + p, 0) / presets.length);
          return;
        }
        results[i] = [...message.variants];
        worker.terminate();
        if (presets.every((_, k) => results[k])) {
          const seen = new Set<string>();
          resolve(
            results.flat().filter((v) => {
              const key = placementKey(v.doc);
              if (seen.has(key)) {
                return false;
              }
              seen.add(key);
              return true;
            }),
          );
        }
      };
      worker.onerror = (event) => {
        for (const w of workers) {
          w.terminate();
        }
        reject(new Error(event.message));
      };
      const request: PlacementRequest = { doc, preset, ...settings };
      worker.postMessage(request);
    });
  });
  return {
    result,
    cancel() {
      for (const w of workers) {
        w.terminate();
      }
    },
  };
}
