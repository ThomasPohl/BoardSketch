/**
 * Grid coordinates in hole steps (1 = 2.54 mm), 0-based, origin top left.
 * The y axis points down, matching SVG.
 */
export interface GridPos {
  readonly col: number;
  readonly row: number;
}

/** Clockwise rotation in degrees (as seen from the component side). */
export type Rotation = 0 | 90 | 180 | 270;

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/** Pitch of the hole grid in millimetres. */
export const GRID_PITCH_MM = 2.54;

/** Stable map key for a hole. */
export type HoleKey = `${number},${number}`;

export function holeKey(pos: GridPos): HoleKey {
  return `${pos.col},${pos.row}`;
}

export function addPos(a: GridPos, b: GridPos): GridPos {
  return { col: a.col + b.col, row: a.row + b.row };
}

export function samePos(a: GridPos, b: GridPos): boolean {
  return a.col === b.col && a.row === b.row;
}

/** Whether two holes are next to each other horizontally or vertically (not diagonally). */
export function isAdjacent(a: GridPos, b: GridPos): boolean {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row) === 1;
}

/**
 * Rotates an offset clockwise around the origin.
 * `0 - x` instead of `-x` avoids producing `-0`.
 */
export function rotateOffset(offset: GridPos, rotation: Rotation): GridPos {
  const { col, row } = offset;
  switch (rotation) {
    case 0:
      return { col, row };
    case 90:
      return { col: 0 - row, row: col };
    case 180:
      return { col: 0 - col, row: 0 - row };
    case 270:
      return { col: row, row: 0 - col };
  }
}

/** Next rotation step clockwise. */
export function rotateClockwise(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation;
}

/**
 * Row label as printed on Veroboard: A … Z, AA, AB, …
 * (bijective base 26).
 */
export function rowLabel(row: number): string {
  let n = row + 1;
  let label = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Column label, 1-based. */
export function colLabel(col: number): string {
  return String(col + 1);
}

/** Human-readable hole label such as `C7`. Language-neutral. */
export function holeLabel(pos: GridPos): string {
  return `${rowLabel(pos.row)}${colLabel(pos.col)}`;
}
