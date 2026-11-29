/* Plain 2D geometry in board or schematic units. */

/** A point that need not lie on a hole, e.g. the pointer position in grid units. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
