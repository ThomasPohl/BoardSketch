import { resolvePins } from '../derive/pins';
import { isOnBoard, nextAlongStrip } from '../model/board';
import type { BoardDocument } from '../model/document';
import type { GridPos } from '../model/grid';

/** Every position the document uses: pins, wire ends and cuts (a gap also covers the hole after it). */
export function usedPositions(doc: BoardDocument): GridPos[] {
  const used: GridPos[] = [];
  for (const c of doc.components) {
    used.push(...resolvePins(c).map((p) => p.pos));
  }
  for (const w of doc.wires) {
    used.push(w.from, w.to);
  }
  for (const cut of doc.cuts) {
    used.push(cut.at);
    if (cut.kind === 'gap') {
      const next = nextAlongStrip(doc.board, cut.at);
      if (isOnBoard(doc.board, next)) {
        used.push(next);
      }
    }
  }
  return used;
}

/** Smallest box around everything the document uses, or `undefined` for an empty board. */
export function usedBounds(
  doc: BoardDocument,
): { minCol: number; maxCol: number; minRow: number; maxRow: number } | undefined {
  const used = usedPositions(doc);
  if (used.length === 0) {
    return undefined;
  }
  return {
    minCol: Math.min(...used.map((p) => p.col)),
    maxCol: Math.max(...used.map((p) => p.col)),
    minRow: Math.min(...used.map((p) => p.row)),
    maxRow: Math.max(...used.map((p) => p.row)),
  };
}
