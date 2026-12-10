import type { Board, BoardType, CopperStrip, StripDirection } from './document';
import type { GridPos } from './grid';

/* Geometry of the hole grid: positions, linear indices and the copper on the bottom side. */

export function isOnBoard(board: Board, pos: GridPos): boolean {
  return pos.col >= 0 && pos.col < board.cols && pos.row >= 0 && pos.row < board.rows;
}

/** Whether holes can be joined by solder blobs: every board type that is soldered. */
export function takesSolderBlobs(board: Board): boolean {
  return board.type !== 'breadboard';
}

/** Linear index of a hole; only valid for positions on the board. */
export function holeIndex(board: Board, pos: GridPos): number {
  return pos.row * board.cols + pos.col;
}

export function holeAt(board: Board, index: number): GridPos {
  return { col: index % board.cols, row: Math.floor(index / board.cols) };
}

export const BOARD_TYPES: readonly BoardType[] = [
  'stripboard',
  'perfboard',
  'tripad',
  'breadboard',
  'busboard',
];

/** Board size a type is made for, applied when the type is chosen; other types keep their size. */
export const BOARD_TYPE_SIZES: Partial<Record<BoardType, Pick<Board, 'cols' | 'rows'>>> = {
  busboard: { cols: 17, rows: 19 },
};

// --- Copper presets ----------------------------------------------------------

/** Rows of one breadboard section (rails, spacer, 5 holes, channel, 5 holes, spacer, rails). */
const BREADBOARD_PATTERN = 17;
/** Terminal strips of a breadboard section: first row and length within the pattern. */
const BREADBOARD_TERMINALS = [
  { start: 3, length: 5 },
  { start: 9, length: 5 },
];
/** Power rail rows within the pattern; each rail is one strip along the board. */
const BREADBOARD_RAILS = [0, 1, 15, 16];

/**
 * Busboard, written for horizontal blocks (`a` = column, `b` = row on a 17 × 19 board):
 * - first and last line: large pad in the corner, one bare hole, two joined holes,
 *   blocks of three, two joined holes, one bare hole, large pad
 * - all other lines: blocks of three between the outer positions
 * - outer positions of the third to third-last line: one bus each, across the lines
 * - outer positions of the second and second-last line: bare holes
 */
function busboardStrips(
  along: number,
  across: number,
  add: (b: number, a0: number, a1: number) => void,
  addAcross: (a: number, b0: number, b1: number) => void,
) {
  const edgeLines = across > 1 ? [0, across - 1] : [0];
  const last = along - 3; // last hole between the bare holes of an edge line
  for (const b of edgeLines) {
    add(b, 2, Math.min(3, last));
    for (let a = 4; a + 2 <= last - 2; a += 3) {
      add(b, a, a + 2);
    }
    if (last - 1 > 3) {
      add(b, last - 1, last);
    }
  }
  for (let b = 1; b < across - 1; b++) {
    for (let a = 1; a < along - 1; a += 3) {
      add(b, a, Math.min(a + 2, along - 2));
    }
  }
  for (const a of along > 1 ? [0, along - 1] : [0]) {
    addAcross(a, 2, across - 3);
  }
}

/**
 * Builds strips in "horizontal" coordinates (`a` along, `b` across) and maps them
 * to the board, so every preset only has to be written for one orientation.
 */
function oriented(direction: StripDirection, along: number, across: number) {
  const pos = (a: number, b: number): GridPos =>
    direction === 'horizontal' ? { col: a, row: b } : { col: b, row: a };
  const strips: CopperStrip[] = [];
  /** Adds a strip from `a0` to `a1` (inclusive) on line `b`; single holes stay plain pads. */
  const add = (b: number, a0: number, a1: number) => {
    const end = Math.min(a1, along - 1);
    if (b >= 0 && b < across && end > a0) {
      strips.push({ from: pos(a0, b), to: pos(end, b) });
    }
  };
  /** Adds a strip across the lines, from `b0` to `b1` (inclusive) at position `a`. */
  const addAcross = (a: number, b0: number, b1: number) => {
    const end = Math.min(b1, across - 1);
    if (a >= 0 && a < along && end > b0) {
      strips.push({ from: pos(a, b0), to: pos(a, end) });
    }
  };
  return { strips, add, addAcross };
}

/**
 * Copper strips of a board type. `direction` is the direction of the strips
 * (stripboard, tripad) or of the power rails (breadboard); perfboard has none.
 * Holes that are on no strip are single pads.
 */
export function presetStrips(
  type: BoardType,
  cols: number,
  rows: number,
  direction: StripDirection,
): CopperStrip[] {
  const along = direction === 'horizontal' ? cols : rows;
  const across = direction === 'horizontal' ? rows : cols;
  const { strips, add, addAcross } = oriented(direction, along, across);
  switch (type) {
    case 'stripboard':
      for (let b = 0; b < across; b++) {
        add(b, 0, along - 1);
      }
      break;
    case 'perfboard':
      break;
    case 'tripad':
      for (let b = 0; b < across; b++) {
        for (let a = 0; a < along; a += 3) {
          add(b, a, a + 2);
        }
      }
      break;
    case 'breadboard':
      for (let base = 0; base < across; base += BREADBOARD_PATTERN) {
        for (const rail of BREADBOARD_RAILS) {
          add(base + rail, 0, along - 1);
        }
        for (const { start, length } of BREADBOARD_TERMINALS) {
          for (let a = 0; a < along; a++) {
            addAcross(a, base + start, base + start + length - 1);
          }
        }
      }
      break;
    case 'busboard':
      busboardStrips(along, across, add, addAcross);
      break;
  }
  return strips;
}

/**
 * Copper of a hole that is on no strip: a normal `pad`, a `large` pad, or
 * `none` (a bare hole). Holes on a strip are not described here.
 */
export type PadKind = 'pad' | 'large' | 'none';

/**
 * Copper of every hole that is on no strip, indexed by `holeIndex`
 * (`none` for holes on a strip, which are drawn with their strip).
 */
export function padKinds(board: Board): readonly PadKind[] {
  const index = copperIndex(board);
  const kinds: PadKind[] = Array.from(index.strip, (s) =>
    s >= 0 || board.type === 'breadboard' ? 'none' : 'pad',
  );
  if (board.type === 'busboard') {
    const along = board.stripDirection === 'horizontal' ? board.cols : board.rows;
    const across = board.stripDirection === 'horizontal' ? board.rows : board.cols;
    const at = (a: number, b: number): GridPos =>
      board.stripDirection === 'horizontal' ? { col: a, row: b } : { col: b, row: a };
    const set = (a: number, b: number, kind: PadKind) => {
      const p = at(a, b);
      if (isOnBoard(board, p) && index.strip[holeIndex(board, p)] === -1) {
        kinds[holeIndex(board, p)] = kind;
      }
    };
    for (const b of [0, across - 1]) {
      set(1, b, 'none');
      set(along - 2, b, 'none');
    }
    for (const b of [1, across - 2]) {
      set(0, b, 'none');
      set(along - 1, b, 'none');
    }
    for (const b of [0, across - 1]) {
      set(0, b, 'large');
      set(along - 1, b, 'large');
    }
  }
  return kinds;
}

/** The copper strips of a board. */
export function boardStrips(board: Board): readonly CopperStrip[] {
  return copperIndex(board).strips;
}

/** All holes of a strip, from `from` to `to`. */
export function stripHoles(strip: CopperStrip): GridPos[] {
  const dc = Math.sign(strip.to.col - strip.from.col);
  const dr = Math.sign(strip.to.row - strip.from.row);
  const n = Math.max(
    Math.abs(strip.to.col - strip.from.col),
    Math.abs(strip.to.row - strip.from.row),
  );
  return Array.from({ length: n + 1 }, (_, i) => ({
    col: strip.from.col + i * dc,
    row: strip.from.row + i * dr,
  }));
}

/** Whether two boards have the same size and copper. */
export function sameBoard(a: Board, b: Board): boolean {
  return (
    a.cols === b.cols &&
    a.rows === b.rows &&
    a.type === b.type &&
    a.stripDirection === b.stripDirection
  );
}

// --- Copper adjacency ----------------------------------------------------------

/** Which holes the copper joins, indexed by `holeIndex`. */
export interface CopperIndex {
  readonly strips: readonly CopperStrip[];
  /** Next hole along the strip, or -1 at the end of a strip and for single pads. */
  readonly next: Int32Array;
  /** Previous hole along the strip, or -1. */
  readonly prev: Int32Array;
  /** Index into `strips`, or -1 for single pads. */
  readonly strip: Int32Array;
  /** Position along the strip, counted from `from` (0 for single pads). */
  readonly along: Int32Array;
}

const indexCache = new WeakMap<Board, CopperIndex>();

/** Copper adjacency of a board; computed once per (immutable) board object. */
export function copperIndex(board: Board): CopperIndex {
  const cached = indexCache.get(board);
  if (cached) {
    return cached;
  }
  const count = board.cols * board.rows;
  const strips = presetStrips(board.type, board.cols, board.rows, board.stripDirection);
  const next = new Int32Array(count).fill(-1);
  const prev = new Int32Array(count).fill(-1);
  const strip = new Int32Array(count).fill(-1);
  const along = new Int32Array(count);
  strips.forEach((s, k) => {
    let last = -1;
    stripHoles(s).forEach((pos, i) => {
      const h = holeIndex(board, pos);
      strip[h] = k;
      along[h] = i;
      if (last >= 0) {
        next[last] = h;
        prev[h] = last;
      }
      last = h;
    });
  });
  const index = { strips, next, prev, strip, along };
  indexCache.set(board, index);
  return index;
}

/** The next hole along the copper strip through `pos`, if there is one. */
export function nextAlongStrip(board: Board, pos: GridPos): GridPos | undefined {
  if (!isOnBoard(board, pos)) {
    return undefined;
  }
  const n = copperIndex(board).next[holeIndex(board, pos)] ?? -1;
  return n < 0 ? undefined : holeAt(board, n);
}

/** The previous hole along the copper strip through `pos`, if there is one. */
export function prevAlongStrip(board: Board, pos: GridPos): GridPos | undefined {
  if (!isOnBoard(board, pos)) {
    return undefined;
  }
  const n = copperIndex(board).prev[holeIndex(board, pos)] ?? -1;
  return n < 0 ? undefined : holeAt(board, n);
}

/**
 * The hole on the other side of a knife cut at `at`: the next hole along its
 * strip, or (for a cut that no longer lies on a strip, e.g. after changing
 * the board type) the neighbour in the board's strip direction.
 */
export function gapPartner(board: Board, at: GridPos): GridPos {
  return (
    nextAlongStrip(board, at) ??
    (board.stripDirection === 'horizontal'
      ? { col: at.col + 1, row: at.row }
      : { col: at.col, row: at.row + 1 })
  );
}
