import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { holeIndex, isOnBoard } from '../model/board';
import type { BoardDocument, ComponentInstance } from '../model/document';
import { ROTATIONS } from '../model/grid';
import { usedBounds } from './bounds';
import { cleanupLayout } from './cleanup';
import { type PinGroups, pinGroups } from './connectivity';
import { type LayoutMetrics, layoutMetrics } from './metrics';
import { routeForPlacement } from './route';

/*
 * Stage 3 of the layout optimization: search for a better placement.
 *
 * Simulated annealing over the positions and rotations of the components.
 * Every candidate placement is scored by routing it (`routeForPlacement`),
 * so cuts and wires always match the circuit; its body overlaps are
 * penalised. The circuit itself cannot change, because only placement moves.
 */

/** What a candidate is scored by; smaller is better. */
export interface PlacementWeights {
  /** Per hole of the box around everything on the board. */
  readonly area: number;
  /** Per cut. */
  readonly cuts: number;
  /** Per wire. */
  readonly wires: number;
  /** Per hole step of wire length. */
  readonly wireLength: number;
}

export const PLACEMENT_PRESETS = {
  /** Smallest board, even if it takes more wires. */
  compact: { area: 1, cuts: 0.5, wires: 1, wireLength: 0.2 },
  balanced: { area: 0.2, cuts: 1.5, wires: 1.5, wireLength: 0.25 },
  /** Fewest cuts and wires; the board may stay large. */
  fewCuts: { area: 0.02, cuts: 3, wires: 3, wireLength: 0.3 },
} as const satisfies Record<string, PlacementWeights>;

export type PlacementPreset = keyof typeof PLACEMENT_PRESETS;

export interface PlacementOptions {
  /** Creates ids for the cuts and wires of the variants. */
  readonly newId: () => string;
  /** Components that must not move (ids). */
  readonly locked?: readonly string[];
  /** Annealing steps per variant. Default 1000. */
  readonly iterations?: number;
  /** Makes the search reproducible. Default 1. */
  readonly seed?: number;
  /** Which variants to search for. Default all. */
  readonly presets?: readonly PlacementPreset[];
  /** Called now and then with the steps done so far and in total. */
  readonly onProgress?: (done: number, total: number) => void;
}

export interface PlacementVariant {
  readonly preset: PlacementPreset;
  /** Re-placed and freshly routed document, board trimmed to the used area. */
  readonly doc: BoardDocument;
  readonly metrics: LayoutMetrics;
  /** Number of components that changed position or rotation. */
  readonly moved: number;
}

/** Large enough that no saving in cuts, wires or area can pay for a collision. */
const PENALTY = 1000;

/** Small deterministic random generator. */
function random(seed: number) {
  let s = seed >>> 0;
  return (max: number) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
}

function counter() {
  let n = 0;
  return () => `s${++n}`;
}

/** Score of a placement; `Infinity` if a pin would be off the board. */
function score(
  doc: BoardDocument,
  components: readonly ComponentInstance[],
  groups: PinGroups,
  weights: PlacementWeights,
  newId: () => string,
): number {
  const holes = new Set<number>();
  let clashes = 0;
  for (const component of components) {
    for (const pin of resolvePins(component)) {
      if (!isOnBoard(doc.board, pin.pos)) {
        return Number.POSITIVE_INFINITY;
      }
      const hole = holeIndex(doc.board, pin.pos);
      if (holes.has(hole)) {
        clashes++;
      }
      holes.add(hole);
    }
  }
  const placed = { ...doc, components };
  const routed = routeForPlacement(placed, groups, newId, { verify: false }).doc;
  const metrics = layoutMetrics(routed);
  const box = usedBounds(routed);
  const area = box ? (box.maxCol - box.minCol + 1) * (box.maxRow - box.minRow + 1) : 0;
  return (
    weights.area * area +
    weights.cuts * metrics.cuts +
    weights.wires * metrics.wires +
    weights.wireLength * metrics.wireLength +
    PENALTY * (clashes + overlappingBodies(placed).length)
  );
}

/** One random change of the placement, or `undefined` if the draw changes nothing. */
function propose(
  state: readonly ComponentInstance[],
  movable: readonly number[],
  next: (max: number) => number,
): ComponentInstance[] | undefined {
  const i = movable[next(movable.length)] as number;
  const c = state[i] as ComponentInstance;
  const result = [...state];
  const kind = next(10);
  if (kind < 5) {
    const dx = next(7) - 3;
    const dy = next(7) - 3;
    if (dx === 0 && dy === 0) {
      return undefined;
    }
    result[i] = { ...c, position: { col: c.position.col + dx, row: c.position.row + dy } };
  } else if (kind < 7) {
    const at = ROTATIONS.indexOf(c.rotation);
    result[i] = { ...c, rotation: ROTATIONS[(at + 1 + next(3)) % 4] ?? c.rotation };
  } else {
    const j = movable[next(movable.length)] as number;
    const d = state[j] as ComponentInstance;
    if (i === j) {
      return undefined;
    }
    result[i] = { ...c, position: d.position };
    result[j] = { ...d, position: c.position };
  }
  return result;
}

/** Placement as a string, to find variants that are the same. */
const placementKey = (components: readonly ComponentInstance[]) =>
  components.map((c) => `${c.id}@${c.position.col},${c.position.row}r${c.rotation}`).join(' ');

/**
 * Searches for placements of the components that need a smaller board or
 * fewer cuts and wires, without changing the circuit. Returns up to one
 * variant per preset that is better than the current placement under that
 * preset's weights; empty if nothing better was found.
 *
 * Cuts and wires of the variants are derived afresh, so the user's own wire
 * positions are not kept. Variants never have more body overlaps than the
 * input.
 */
export function searchPlacements(
  doc: BoardDocument,
  options: PlacementOptions,
): PlacementVariant[] {
  const {
    newId,
    iterations = 1000,
    seed = 1,
    presets = Object.keys(PLACEMENT_PRESETS) as PlacementPreset[],
  } = options;
  const locked = new Set(options.locked ?? []);
  const movable = doc.components.flatMap((c, i) => (locked.has(c.id) ? [] : [i]));
  if (movable.length === 0) {
    return [];
  }
  const groups = pinGroups(derive(doc));
  const overlapsBefore = overlappingBodies(doc).length;
  const variants: PlacementVariant[] = [];
  const seen = new Set<string>([placementKey(doc.components)]);

  presets.forEach((preset, p) => {
    const weights: PlacementWeights = PLACEMENT_PRESETS[preset];
    // Seeded by the preset itself, so a preset searched alone gives the same variant.
    const next = random(seed * 7919 + Object.keys(PLACEMENT_PRESETS).indexOf(preset));
    const evalId = counter();
    const initial = score(doc, doc.components, groups, weights, evalId);
    let state = doc.components;
    let current = initial;
    let best = state;
    let bestScore = initial;
    const start = Math.max(0.05 * initial, 1);
    const end = start * 0.01;
    for (let step = 0; step < iterations; step++) {
      if (step % 25 === 0) {
        options.onProgress?.(p * iterations + step, presets.length * iterations);
      }
      const candidate = propose(state, movable, next);
      if (!candidate) {
        continue;
      }
      const value = score(doc, candidate, groups, weights, evalId);
      const temperature = start * (end / start) ** (step / iterations);
      const accept =
        value <= current ||
        next(1_000_000) / 1_000_000 < Math.exp((current - value) / temperature);
      if (accept) {
        state = candidate;
        current = value;
        if (value < bestScore) {
          best = candidate;
          bestScore = value;
        }
      }
    }
    if (bestScore >= initial * 0.99 - 1e-9) {
      return;
    }
    const key = placementKey(best);
    if (seen.has(key)) {
      return;
    }
    const routed = routeForPlacement({ ...doc, components: best }, groups, newId);
    if (!routed.ok || overlappingBodies(routed.doc).length > overlapsBefore) {
      return;
    }
    const final = cleanupLayout(routed.doc, { cuts: false, wires: false }).doc;
    seen.add(key);
    variants.push({
      preset,
      doc: final,
      metrics: layoutMetrics(final),
      moved: best.filter((c, i) => c !== doc.components[i]).length,
    });
  });
  options.onProgress?.(presets.length * iterations, presets.length * iterations);
  return variants;
}
