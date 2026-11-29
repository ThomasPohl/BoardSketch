import type { Point } from '../model/geometry';
import { collinearOverlap, key, onSegment, samePoint, segmentHitsRect } from './geometry';
import type { SchematicRect } from './types';

export interface Seg {
  readonly netId: number;
  readonly a: Point;
  readonly b: Point;
}

export class Router {
  readonly segs: Seg[] = [];
  /** Points reserved by a net: pin tips, stub ends, wire corners. -1 = no net. */
  readonly owner = new Map<string, number>();
  readonly obstacles: SchematicRect[] = [];

  reserve(p: Point, netId: number): void {
    this.owner.set(key(p), netId);
  }

  addSeg(netId: number, a: Point, b: Point): void {
    if (!samePoint(a, b)) {
      this.segs.push({ netId, a, b });
    }
    this.reserve(a, netId);
    this.reserve(b, netId);
  }

  /** Whether an axis-parallel segment can be added for `netId` without touching anything else. */
  segmentOk(netId: number, a: Point, b: Point): boolean {
    if (a.x !== b.x && a.y !== b.y) {
      return false;
    }
    if (samePoint(a, b)) {
      const o = this.owner.get(key(a));
      return o === undefined || o === netId;
    }
    for (const r of this.obstacles) {
      if (segmentHitsRect(a, b, r)) {
        return false;
      }
    }
    // Reserved points of other nets on the segment (including its ends).
    const steps = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const sx = Math.sign(b.x - a.x);
    const sy = Math.sign(b.y - a.y);
    for (let i = 0; i <= steps; i++) {
      const o = this.owner.get(`${a.x + sx * i},${a.y + sy * i}`);
      if (o !== undefined && o !== netId) {
        return false;
      }
    }
    for (const s of this.segs) {
      if (s.netId === netId) {
        continue;
      }
      if (collinearOverlap(a, b, s.a, s.b)) {
        return false;
      }
      // Our ends on their wire would read as a junction.
      if (onSegment(a, s.a, s.b) || onSegment(b, s.a, s.b)) {
        return false;
      }
    }
    return true;
  }

  pathOk(netId: number, points: readonly Point[]): boolean {
    for (let i = 1; i < points.length; i++) {
      if (!this.segmentOk(netId, points[i - 1] as Point, points[i] as Point)) {
        return false;
      }
    }
    return true;
  }
}

/** Candidate orthogonal paths from s to t: two L shapes, then Z and U shapes via channels. */
export function candidatePaths(s: Point, t: Point): Point[][] {
  const paths: Point[][] = [];
  const dedupe = (pts: Point[]) =>
    pts.filter((p, i) => i === 0 || !samePoint(p, pts[i - 1] as Point));
  if (s.x === t.x || s.y === t.y) {
    paths.push([s, t]);
  }
  paths.push(dedupe([s, { x: t.x, y: s.y }, t]), dedupe([s, { x: s.x, y: t.y }, t]));
  const xs = new Set<number>([Math.round((s.x + t.x) / 2)]);
  const ys = new Set<number>([Math.round((s.y + t.y) / 2)]);
  for (let k = 1; k <= 12; k++) {
    for (const v of [s.x - k, s.x + k, t.x - k, t.x + k]) {
      xs.add(v);
    }
    for (const v of [s.y - k, s.y + k, t.y - k, t.y + k]) {
      ys.add(v);
    }
  }
  for (const x of xs) {
    paths.push(dedupe([s, { x, y: s.y }, { x, y: t.y }, t]));
  }
  for (const y of ys) {
    paths.push(dedupe([s, { x: s.x, y }, { x: t.x, y }, t]));
  }
  return paths;
}

/** Paths with two channels (four corners), for pins that face away from each other. */
export function detourPaths(s: Point, t: Point): Point[][] {
  const paths: Point[][] = [];
  const offsets = [1, 2, 3, 4, 6, 8, 12, 16];
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const k of offsets) {
    for (const v of [s.x - k, s.x + k, t.x - k, t.x + k]) {
      xs.add(v);
    }
    for (const v of [s.y - k, s.y + k, t.y - k, t.y + k]) {
      ys.add(v);
    }
  }
  for (const x of xs) {
    for (const y of ys) {
      // Leave vertically, cross over, approach horizontally – and the other way round.
      paths.push([s, { x: s.x, y }, { x, y }, { x, y: t.y }, t]);
      paths.push([s, { x, y: s.y }, { x, y }, { x: t.x, y }, t]);
    }
  }
  return paths;
}

export function pathCost(points: readonly Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    len += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  return len + 3 * (points.length - 2);
}

export const manhattan = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
