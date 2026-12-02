import type { BodyShape, CustomFootprint, Point, ShapeStyle } from '@board-sketch/core';

/*
 * Drawing logic of the footprint editor, without DOM, so it can be tested.
 * Coordinates are grid units relative to the footprint origin (pin 1).
 */

export type DraftTool = 'pin' | 'rect' | 'circle' | 'line' | 'erase';

/** Body shapes snap to half holes: edges between two holes are common. */
export const snapHalf = (v: number): number => Math.round(v * 2) / 2 + 0;

const snapPoint = (p: Point): Point => ({ x: snapHalf(p.x), y: snapHalf(p.y) });

/** The shape a drag from `from` to `to` draws, or `null` if it would be empty. */
export function shapeFromDrag(
  tool: DraftTool,
  from: Point,
  to: Point,
  style: ShapeStyle,
): BodyShape | null {
  const a = snapPoint(from);
  const b = snapPoint(to);
  switch (tool) {
    case 'rect': {
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      if (w === 0 || h === 0) {
        return null;
      }
      const rect = { kind: 'rect' as const, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h };
      return style === 'body' ? rect : { ...rect, style };
    }
    case 'circle': {
      const r = snapHalf(Math.hypot(b.x - a.x, b.y - a.y));
      if (r === 0) {
        return null;
      }
      const circle = { kind: 'circle' as const, cx: a.x, cy: a.y, r };
      return style === 'body' ? circle : { ...circle, style };
    }
    case 'line':
      return a.x === b.x && a.y === b.y
        ? null
        : { kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    default:
      return null;
  }
}

function distanceToLine(p: Point, s: Extract<BodyShape, { kind: 'line' }>): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
  const k = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (s.x1 + k * dx), p.y - (s.y1 + k * dy));
}

function hits(shape: BodyShape, p: Point): boolean {
  switch (shape.kind) {
    case 'rect':
      return (
        p.x >= shape.x && p.x <= shape.x + shape.w && p.y >= shape.y && p.y <= shape.y + shape.h
      );
    case 'circle':
      return Math.hypot(p.x - shape.cx, p.y - shape.cy) <= shape.r;
    case 'line':
      return distanceToLine(p, shape) <= 0.25;
    case 'text':
      return Math.hypot(p.x - shape.x, p.y - shape.y) <= 0.5;
  }
}

/** Index of the topmost shape under `p` (drawn last), or -1. */
export function shapeAt(body: readonly BodyShape[], p: Point): number {
  for (let i = body.length - 1; i >= 0; i--) {
    const shape = body[i];
    if (shape && hits(shape, p)) {
      return i;
    }
  }
  return -1;
}

export interface DraftBounds {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Minimum drawing area around the origin, in holes. */
const MIN_AREA = { minX: -3, minY: -3, maxX: 9, maxY: 9 };
const PADDING = 2;

/** Visible area of the editor: everything drawn plus some room to grow. */
export function draftBounds(fp: CustomFootprint): DraftBounds {
  const xs: number[] = [MIN_AREA.minX, MIN_AREA.maxX];
  const ys: number[] = [MIN_AREA.minY, MIN_AREA.maxY];
  for (const p of fp.pins) {
    xs.push(p.offset.col);
    ys.push(p.offset.row);
  }
  for (const s of fp.body) {
    switch (s.kind) {
      case 'rect':
        xs.push(s.x, s.x + s.w);
        ys.push(s.y, s.y + s.h);
        break;
      case 'circle':
        xs.push(s.cx - s.r, s.cx + s.r);
        ys.push(s.cy - s.r, s.cy + s.r);
        break;
      case 'line':
        xs.push(s.x1, s.x2);
        ys.push(s.y1, s.y2);
        break;
      case 'text':
        xs.push(s.x);
        ys.push(s.y);
        break;
    }
  }
  const minX = Math.floor(Math.min(...xs)) - PADDING;
  const minY = Math.floor(Math.min(...ys)) - PADDING;
  const maxX = Math.ceil(Math.max(...xs)) + PADDING;
  const maxY = Math.ceil(Math.max(...ys)) + PADDING;
  return { x: minX - 0.5, y: minY - 0.5, w: maxX - minX + 1, h: maxY - minY + 1 };
}
