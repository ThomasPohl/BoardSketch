import { builtinLibrary } from '../library/builtin';
import { libraryOf } from '../library/custom';
import type { BoardDocument, ComponentInstance } from '../model/document';
import type { BodyShape, FootprintLibrary } from '../model/footprint';
import { addPos, rotateOffset } from '../model/grid';
import type { LayoutHint } from './hints';

/*
 * Body collisions: two parts cannot occupy the same place on the board.
 * Hole occupancy (derive) only sees pins; the bodies of neighbouring parts
 * can still overlap, for example a TO-220 next to an electrolytic capacitor.
 */

/** A solid area of a part in board coordinates (hole steps). */
type Area = RectArea | CircleArea;

interface RectArea {
  readonly kind: 'rect';
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

interface CircleArea {
  readonly kind: 'circle';
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Overlaps smaller than this (in hole steps) count as touching, not as colliding. */
const TOUCH = 0.02;

/** Whether a shape is part of the physical body (not a mark, a line or a label). */
const isSolid = (shape: BodyShape): shape is Extract<BodyShape, { kind: 'rect' | 'circle' }> =>
  (shape.kind === 'rect' || shape.kind === 'circle') && (shape.style ?? 'body') === 'body';

/**
 * Solid areas of a part on the board, rotated around its anchor. Empty for
 * unknown footprints. Rotations are multiples of 90°, so rectangles stay
 * axis-aligned.
 */
export function bodyAreas(
  component: ComponentInstance,
  library: FootprintLibrary = builtinLibrary,
): Area[] {
  const def = library.get(component.footprint);
  if (!def) {
    return [];
  }
  const at = (x: number, y: number) =>
    addPos(component.position, rotateOffset({ col: x, row: y }, component.rotation));
  return def
    .build(component.params)
    .body.filter(isSolid)
    .map((shape): Area => {
      if (shape.kind === 'circle') {
        const c = at(shape.cx, shape.cy);
        return { kind: 'circle', x: c.col, y: c.row, r: shape.r };
      }
      const a = at(shape.x, shape.y);
      const b = at(shape.x + shape.w, shape.y + shape.h);
      return {
        kind: 'rect',
        minX: Math.min(a.col, b.col),
        minY: Math.min(a.row, b.row),
        maxX: Math.max(a.col, b.col),
        maxY: Math.max(a.row, b.row),
      };
    });
}

function overlap(a: Area, b: Area): boolean {
  if (a.kind === 'rect' && b.kind === 'rect') {
    return (
      a.minX < b.maxX - TOUCH &&
      b.minX < a.maxX - TOUCH &&
      a.minY < b.maxY - TOUCH &&
      b.minY < a.maxY - TOUCH
    );
  }
  if (a.kind === 'circle' && b.kind === 'circle') {
    return Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - TOUCH;
  }
  const rect = (a.kind === 'rect' ? a : b) as RectArea;
  const circle = (a.kind === 'circle' ? a : b) as CircleArea;
  const nearestX = Math.max(rect.minX, Math.min(circle.x, rect.maxX));
  const nearestY = Math.max(rect.minY, Math.min(circle.y, rect.maxY));
  return Math.hypot(circle.x - nearestX, circle.y - nearestY) < circle.r - TOUCH;
}

/** Pairs of parts whose bodies overlap, one hint per pair (first part in document order). */
export function overlappingBodies(doc: BoardDocument): LayoutHint[] {
  const library = libraryOf(doc);
  const parts = doc.components.map((c) => ({ id: c.id, areas: bodyAreas(c, library) }));
  const hints: LayoutHint[] = [];
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      if (a && b && a.areas.some((x) => b.areas.some((y) => overlap(x, y)))) {
        hints.push({ kind: 'bodies-overlap', componentId: a.id, otherComponentId: b.id });
      }
    }
  }
  return hints;
}
