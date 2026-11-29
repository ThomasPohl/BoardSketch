import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { holeIndex, isOnBoard } from '../model/board';
import type { Board, BoardDocument, ComponentInstance } from '../model/document';
import { ROTATIONS, samePos } from '../model/grid';
import { usedBounds } from './bounds';
import { trimBoard } from './cleanup';
import { partitionKey, pinGroups } from './connectivity';
import { type LayoutMetrics, layoutMetrics } from './metrics';
import { routeForPlacement } from './route';
import { PIECE_PENALTY, type Plan, planPieces } from './split';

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

/**
 * What may happen to the board size: `shrink` searches within the current
 * board and cuts the result down to the used area; `keep` searches within it
 * and leaves the size alone (the area then does not count); `grow` also
 * allows a larger board if that saves cuts and wires, and cuts the result
 * down to the used area.
 */
export type BoardSizeMode = 'shrink' | 'keep' | 'grow';

/** The presets worth searching for: without an area to save, "compact" has no meaning. */
export function defaultPresets(boardSize: BoardSizeMode): PlacementPreset[] {
  return boardSize === 'keep' ? ['balanced', 'fewCuts'] : ['compact', 'balanced', 'fewCuts'];
}

/** The board a search works on when it may grow: more room to the right and below. */
function grownBoard(board: Board): Board {
  const extra = (n: number) => Math.max(6, Math.ceil(n * 0.3));
  return {
    ...board,
    cols: Math.min(500, board.cols + extra(board.cols)),
    rows: Math.min(500, board.rows + extra(board.rows)),
  };
}

export interface PlacementOptions {
  /** Creates ids for the cuts and wires of the variants. */
  readonly newId: () => string;
  /** Components that must not move (ids), besides those marked `fixed`. */
  readonly locked?: readonly string[];
  /** Default `shrink`. */
  readonly boardSize?: BoardSizeMode;
  /**
   * Allow pin headers and terminal blocks to be broken into several parts
   * where that helps. Their pieces get the designator of the part plus a
   * letter, and pin numbers start at 1 again in every piece. Default `false`.
   */
  readonly splitConnectors?: boolean;
  /** Annealing steps per variant. Default 1000. */
  readonly iterations?: number;
  /** Makes the search reproducible. Default 1. */
  readonly seed?: number;
  /** Which variants to search for. Default `defaultPresets(boardSize)`. */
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
  /** Number of pin headers and terminal blocks that were broken into pieces. */
  readonly split: number;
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
  searched: readonly ComponentInstance[],
  plan: Plan,
  weights: PlacementWeights,
  newId: () => string,
): number {
  const { components, groups, extra } = plan.normalize(searched);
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
    PIECE_PENALTY * extra +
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
    // One axis at a time: single steps are what packs parts tightly.
    const step = (1 + next(3)) * (next(2) === 0 ? -1 : 1);
    const horizontal = next(2) === 0;
    const dx = horizontal ? step : 0;
    const dy = horizontal ? 0 : step;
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
 * input. With locked or fixed parts the board keeps its origin, so those
 * parts stay on the same holes.
 */
export function searchPlacements(
  doc: BoardDocument,
  options: PlacementOptions,
): PlacementVariant[] {
  const { newId, iterations = 1000, seed = 1, boardSize = 'shrink' } = options;
  const presets = options.presets ?? defaultPresets(boardSize);
  const locked = new Set(options.locked ?? []);
  for (const c of doc.components) {
    if (c.fixed) {
      locked.add(c.id);
    }
  }
  const groups = pinGroups(derive(doc));
  const plan = planPieces(doc, groups, locked, options.splitConnectors === true);
  const movable = plan.components.flatMap((c, i) => (locked.has(c.id) ? [] : [i]));
  if (movable.length === 0) {
    return [];
  }
  const originals = new Map(doc.components.map((c) => [c.id, c]));
  // The search works on a larger board if it may grow; positions stay as they are.
  const work = boardSize === 'grow' ? { ...doc, board: grownBoard(doc.board) } : doc;
  const overlapsBefore = overlappingBodies(doc).length;
  const variants: PlacementVariant[] = [];
  const seen = new Set<string>([placementKey(doc.components)]);

  presets.forEach((preset, p) => {
    const preferred: PlacementWeights = PLACEMENT_PRESETS[preset];
    // The size stays as it is, so there is no area to save.
    const weights = boardSize === 'keep' ? { ...preferred, area: 0 } : preferred;
    // Seeded by the preset itself, so a preset searched alone gives the same variant.
    const next = random(seed * 7919 + Object.keys(PLACEMENT_PRESETS).indexOf(preset));
    const evalId = counter();
    const initial = score(work, plan.components, plan, weights, evalId);
    let state = plan.components;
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
      const value = score(work, candidate, plan, weights, evalId);
      const temperature = start * (end / start) ** (step / iterations);
      const accept =
        value <= current || next(1_000_000) / 1_000_000 < Math.exp((current - value) / temperature);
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
    const built = plan.normalize(best);
    const key = placementKey(built.components);
    if (seen.has(key)) {
      return;
    }
    const base = { ...work, components: built.components };
    const routed = routeForPlacement(base, built.groups, newId);
    if (!routed.ok || overlappingBodies(routed.doc).length > overlapsBefore) {
      return;
    }
    const final =
      boardSize === 'keep' ? routed.doc : trimBoard(routed.doc, { keepOrigin: locked.size > 0 });
    if (partitionKey(pinGroups(derive(final))) !== partitionKey(built.groups)) {
      return;
    }
    seen.add(key);
    variants.push({
      preset,
      doc: final,
      metrics: layoutMetrics(final),
      moved: built.components.filter((c) => {
        const before = originals.get(c.id);
        return !before || before.rotation !== c.rotation || !samePos(before.position, c.position);
      }).length,
      split: built.split,
    });
  });
  options.onProgress?.(presets.length * iterations, presets.length * iterations);
  return variants;
}
