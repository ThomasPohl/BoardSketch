import type { Point } from '../model/geometry';
import type { Rotation } from '../model/grid';
import { type Dir, type SchematicShape, textWidth } from './symbols';
import type { SchematicRect } from './types';

export const DIRS: readonly Dir[] = ['up', 'right', 'down', 'left'];
export const STEP: Readonly<Record<Dir, Point>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Rotates clockwise around the origin (y down), like `rotateOffset` on the board. */
export function rotatePoint(p: Point, r: Rotation): Point {
  switch (r) {
    case 0:
      return p;
    case 90:
      return { x: 0 - p.y, y: p.x };
    case 180:
      return { x: 0 - p.x, y: 0 - p.y };
    case 270:
      return { x: p.y, y: 0 - p.x };
  }
}

export function rotateDir(d: Dir, r: Rotation): Dir {
  return DIRS[(DIRS.indexOf(d) + r / 90) % 4] as Dir;
}

export function transformShape(s: SchematicShape, f: (p: Point) => Point): SchematicShape {
  switch (s.kind) {
    case 'line': {
      const a = f({ x: s.x1, y: s.y1 });
      const b = f({ x: s.x2, y: s.y2 });
      return { kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case 'rect': {
      const a = f({ x: s.x, y: s.y });
      const b = f({ x: s.x + s.w, y: s.y + s.h });
      return {
        kind: 'rect',
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x),
        h: Math.abs(b.y - a.y),
        ...(s.fill ? { fill: true } : {}),
      };
    }
    case 'circle': {
      const c = f({ x: s.cx, y: s.cy });
      return { kind: 'circle', cx: c.x, cy: c.y, r: s.r };
    }
    case 'poly':
      return { ...s, points: s.points.map(f) };
    case 'text': {
      const p = f({ x: s.x, y: s.y });
      return { ...s, x: p.x, y: p.y };
    }
  }
}

export class Bounds {
  minX = Number.POSITIVE_INFINITY;
  minY = Number.POSITIVE_INFINITY;
  maxX = Number.NEGATIVE_INFINITY;
  maxY = Number.NEGATIVE_INFINITY;
  add(x: number, y: number): this {
    this.minX = Math.min(this.minX, x);
    this.minY = Math.min(this.minY, y);
    this.maxX = Math.max(this.maxX, x);
    this.maxY = Math.max(this.maxY, y);
    return this;
  }
  addRect(r: SchematicRect): this {
    return this.add(r.x, r.y).add(r.x + r.w, r.y + r.h);
  }
  get empty(): boolean {
    return this.minX > this.maxX;
  }
  rect(): SchematicRect {
    return this.empty
      ? { x: 0, y: 0, w: 0, h: 0 }
      : { x: this.minX, y: this.minY, w: this.maxX - this.minX, h: this.maxY - this.minY };
  }
}

export function addShape(b: Bounds, s: SchematicShape): void {
  switch (s.kind) {
    case 'line':
      b.add(s.x1, s.y1).add(s.x2, s.y2);
      break;
    case 'rect':
      b.add(s.x, s.y).add(s.x + s.w, s.y + s.h);
      break;
    case 'circle':
      b.add(s.cx - s.r, s.cy - s.r).add(s.cx + s.r, s.cy + s.r);
      break;
    case 'poly':
      for (const p of s.points) {
        b.add(p.x, p.y);
      }
      break;
    case 'text':
      b.addRect(textRect(s.x, s.y, s.text, s.anchor, s.small));
      break;
  }
}

export function textRect(
  x: number,
  y: number,
  text: string,
  anchor: 'start' | 'middle' | 'end',
  small = false,
): SchematicRect {
  const w = textWidth(text, small);
  const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
  return { x: x0, y: y - 0.5, w, h: 1 };
}

export const inflate = (r: SchematicRect, d: number): SchematicRect => ({
  x: r.x - d,
  y: r.y - d,
  w: r.w + 2 * d,
  h: r.h + 2 * d,
});
export const translate = (r: SchematicRect, dx: number, dy: number): SchematicRect => ({
  ...r,
  x: r.x + dx,
  y: r.y + dy,
});
export const overlaps = (a: SchematicRect, b: SchematicRect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const key = (p: Point) => `${p.x},${p.y}`;
export const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/** Whether p lies on the closed axis-parallel segment a–b. */
export function onSegment(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x) {
    return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  }
  return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
}

/** Whether two axis-parallel segments share more than isolated crossing points. */
export function collinearOverlap(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  if (a1.x === a2.x && b1.x === b2.x && a1.x === b1.x) {
    return (
      Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y)) <=
      Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y))
    );
  }
  if (a1.y === a2.y && b1.y === b2.y && a1.y === b1.y) {
    return (
      Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x)) <=
      Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x))
    );
  }
  return false;
}

/** Whether a segment passes through the open interior of a rectangle. */
export function segmentHitsRect(a: Point, b: Point, r: SchematicRect): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y;
}
