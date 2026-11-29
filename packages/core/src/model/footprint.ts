import type { GridPos } from './grid';

export type ParamValue = number | string;
export type ParamValues = Readonly<Record<string, ParamValue>>;

export interface PinDef {
  /** "1", "2", … or "A"/"K" for diodes. */
  readonly id: string;
  /** Optional pin name such as "GND" (user data, not translated). */
  readonly name?: string;
  /** Offset relative to the anchor (pin 1 sits at {0,0}), unrotated. */
  readonly offset: GridPos;
}

/** Body graphics in grid units; rotated together with the pins. */
export type BodyShape =
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly r?: number;
    }
  | { readonly kind: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }
  | {
      readonly kind: 'line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  /** Language-neutral marks only, e.g. "+". */
  | { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: string };

export interface ParamDef {
  /** Also used as translation key (`footprint.param.<key>`). */
  readonly key: string;
  readonly type: 'int' | 'enum';
  readonly default: ParamValue;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly options?: readonly ParamValue[];
}

export type FootprintCategory = 'passive' | 'semiconductor' | 'ic' | 'connector';

export interface FootprintDef {
  /** Also used as translation key (`footprint.<id>.name`). Never change a published id. */
  readonly id: string;
  readonly category: FootprintCategory;
  /** "R", "C", "U", … */
  readonly designatorPrefix: string;
  readonly params: readonly ParamDef[];
  /** Pure function from parameters to pins and body. */
  build(params: ParamValues): { pins: readonly PinDef[]; body: readonly BodyShape[] };
}

/** Footprints by id. */
export type FootprintLibrary = ReadonlyMap<string, FootprintDef>;

export function createLibrary(defs: Iterable<FootprintDef>): FootprintLibrary {
  const lib = new Map<string, FootprintDef>();
  for (const def of defs) {
    if (lib.has(def.id)) {
      throw new Error(`Duplicate footprint id: ${def.id}`);
    }
    lib.set(def.id, def);
  }
  return lib;
}

/** Default value of every parameter, overridden by `overrides`. */
export function defaultParams(def: FootprintDef, overrides: ParamValues = {}): ParamValues {
  const params: Record<string, ParamValue> = {};
  for (const p of def.params) {
    params[p.key] = p.default;
  }
  return { ...params, ...overrides };
}

/**
 * Whether two pin lists are electrically identical: same pin ids at the same
 * offsets, independent of order. Pin names are ignored.
 */
export function samePins(a: readonly PinDef[], b: readonly PinDef[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const byId = new Map(a.map((p) => [p.id, p.offset]));
  if (byId.size !== a.length || new Set(b.map((p) => p.id)).size !== b.length) {
    return false;
  }
  return b.every((p) => {
    const o = byId.get(p.id);
    return o !== undefined && o.col === p.offset.col && o.row === p.offset.row;
  });
}
