import type { BoardDocument } from '../model/document';

/** Numbers that tell how big and how laborious to build a layout is. */
export interface LayoutMetrics {
  readonly cols: number;
  readonly rows: number;
  /** Board area in holes. */
  readonly holes: number;
  readonly cuts: number;
  readonly wires: number;
  readonly topWires: number;
  readonly bottomWires: number;
  /** Total straight-line length of all wires in hole steps (1 = 2.54 mm). */
  readonly wireLength: number;
}

export function layoutMetrics(doc: BoardDocument): LayoutMetrics {
  const { cols, rows } = doc.board;
  const topWires = doc.wires.filter((w) => w.side === 'top').length;
  return {
    cols,
    rows,
    holes: cols * rows,
    cuts: doc.cuts.length,
    wires: doc.wires.length,
    topWires,
    bottomWires: doc.wires.length - topWires,
    wireLength: doc.wires.reduce(
      (sum, w) => sum + Math.hypot(w.to.col - w.from.col, w.to.row - w.from.row),
      0,
    ),
  };
}
