import type { Board } from './document';
import type { GridPos } from './grid';

/* Geometry of the hole grid: positions, linear indices and strip neighbours. */

export function isOnBoard(board: Board, pos: GridPos): boolean {
  return pos.col >= 0 && pos.col < board.cols && pos.row >= 0 && pos.row < board.rows;
}

/** Linear index of a hole; only valid for positions on the board. */
export function holeIndex(board: Board, pos: GridPos): number {
  return pos.row * board.cols + pos.col;
}

export function holeAt(board: Board, index: number): GridPos {
  return { col: index % board.cols, row: Math.floor(index / board.cols) };
}

/** The next hole along the copper strip (may be off the board). */
export function nextAlongStrip(board: Board, pos: GridPos): GridPos {
  return board.stripDirection === 'horizontal'
    ? { col: pos.col + 1, row: pos.row }
    : { col: pos.col, row: pos.row + 1 };
}
