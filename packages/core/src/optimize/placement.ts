import { overlappingBodies } from '../check/collision';
import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import { holeIndex, isOnBoard } from '../model/board';
import type { Board, BoardDocument, ComponentInstance } from '../model/document';
import { type GridPos, ROTATIONS, type Rotation, rotateOffset, samePos } from '../model/grid';
import { usedBounds } from './bounds';
import { trimBoard } from './cleanup';
import { isImprovement, type LayoutAspect } from './compare';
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
  /** Nothing moves, parts only turn where they are (see `ROTATE_ONLY`). */
  rotate: { area: 0.2, cuts: 1.5, wires: 1.5, wireLength: 0.25 },
} as const satisfies Record<string, PlacementWeights>;

export type PlacementPreset = keyof typeof PLACEMENT_PRESETS;

/**
 * Presets that keep every part where it is and only turn parts in place: the
 * smallest change to the user's layout. A half turn of a two-pin part puts its
 * pins on the same holes the other way round, which often saves a cut or wire.
 */
const ROTATE_ONLY: ReadonlySet<PlacementPreset> = new Set(['rotate']);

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
  return boardSize === 'keep'
    ? ['balanced', 'fewCuts', 'rotate']
    : ['compact', 'balanced', 'fewCuts', 'rotate'];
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
  /** How many of `moved` were turned. */
  readonly rotated: number;
  /** Number of pin headers and terminal blocks that were broken into pieces. */
  readonly split: number;
}

/** Large enough that no saving in cuts, wires or area can pay for a collision. */
const PENALTY = 1000;

/**
 * Per unit an aspect is worse than in the user's layout. Larger than any
 * weight, so the search heads for placements that are worse in nothing; small
 * enough that it can still pass through such placements on the way.
 */
const WORSE_PENALTY = 20;

/** Below this (in hole steps), more wire length is rounding, as in `compareLayouts`. */
const WIRE_LENGTH_TOLERANCE = 0.05;

/**
 * Presets for which the board size comes first: a smaller board may cost more
 * cuts, wires and wire length. Without a smaller board, nothing may get worse.
 */
const AREA_FIRST: ReadonlySet<PlacementPreset> = new Set(['compact']);

/** The user's layout, which no variant may be worse than. */
interface Baseline {
  readonly metrics: LayoutMetrics;
  /** Aspects that may get worse, e.g. the area when the board may grow. */
  readonly ignore: readonly LayoutAspect[];
  /** A smaller board pays for everything else (see `AREA_FIRST`). */
  readonly areaFirst: boolean;
}

/** Whether a layout is worth proposing against the baseline. */
function acceptableVariant(baseline: Baseline, metrics: LayoutMetrics): boolean {
  if (baseline.areaFirst && metrics.holes < baseline.metrics.holes) {
    return true;
  }
  return isImprovement(baseline.metrics, metrics, { ignore: baseline.ignore });
}

/** How much worse than the baseline a candidate is, summed over the aspects that count. */
function excess(baseline: Baseline, area: number, metrics: LayoutMetrics): number {
  const over = (aspect: LayoutAspect, value: number, before: number) =>
    baseline.ignore.includes(aspect) ? 0 : Math.max(0, value - before);
  const b = baseline.metrics;
  if (baseline.areaFirst && area < b.holes) {
    return 0;
  }
  return (
    over('area', area, b.holes) +
    over('cuts', metrics.cuts, b.cuts) +
    over('wires', metrics.wires, b.wires) +
    over('wireLength', metrics.wireLength, b.wireLength)
  );
}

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

interface Score {
  /** Smaller is better; `Infinity` if a pin would be off the board. */
  readonly value: number;
  /** Worse than the baseline in nothing (collisions are part of `value` and checked at the end). */
  readonly acceptable: boolean;
}

const OFF_BOARD: Score = { value: Number.POSITIVE_INFINITY, acceptable: false };

/** Score of a placement. */
function score(
  doc: BoardDocument,
  searched: readonly ComponentInstance[],
  plan: Plan,
  weights: PlacementWeights,
  baseline: Baseline,
  newId: () => string,
): Score {
  const { components, groups, extra } = plan.normalize(searched);
  const holes = new Set<number>();
  let clashes = 0;
  for (const component of components) {
    for (const pin of resolvePins(component)) {
      if (!isOnBoard(doc.board, pin.pos)) {
        return OFF_BOARD;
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
  const worse = excess(baseline, area, metrics);
  const collisions = clashes + overlappingBodies(placed).length;
  return {
    value:
      weights.area * area +
      weights.cuts * metrics.cuts +
      weights.wires * metrics.wires +
      weights.wireLength * metrics.wireLength +
      PIECE_PENALTY * extra +
      WORSE_PENALTY * worse +
      PENALTY * collisions,
    acceptable: worse <= WIRE_LENGTH_TOLERANCE,
  };
}

/** The inverse of a rotation. */
const inverse = (rotation: Rotation): Rotation => ((360 - rotation) % 360) as Rotation;

/**
 * The component turned to `rotation` about the middle of its pins (rounded
 * to a hole), so it stays where it is instead of swinging about pin 1.
 */
export function rotateInPlace(c: ComponentInstance, rotation: Rotation): ComponentInstance {
  const pins = resolvePins(c);
  if (pins.length === 0 || rotation === c.rotation) {
    return { ...c, rotation };
  }
  const mid = (pick: (p: GridPos) => number) =>
    Math.round(pins.reduce((sum, p) => sum + pick(p.pos), 0) / pins.length);
  // The middle relative to the position, then unturned into footprint coordinates.
  const fromPosition = {
    col: mid((p) => p.col) - c.position.col,
    row: mid((p) => p.row) - c.position.row,
  };
  const local = rotateOffset(fromPosition, inverse(c.rotation));
  const turned = rotateOffset(local, rotation);
  return {
    ...c,
    rotation,
    position: {
      col: c.position.col + fromPosition.col - turned.col,
      row: c.position.row + fromPosition.row - turned.row,
    },
  };
}

/** The other three rotations of a component. */
const otherRotations = (c: ComponentInstance) => ROTATIONS.filter((r) => r !== c.rotation);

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
    const rotation = otherRotations(c)[next(3)] ?? c.rotation;
    // Mostly in place; now and then about pin 1, which also moves the part.
    result[i] = next(4) === 0 ? { ...c, rotation } : rotateInPlace(c, rotation);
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

/** Upper bound for the rounds of `turnParts`; each round tries every part once. */
const TURN_ROUNDS = 4;

/**
 * Greedy local search over in-place rotations: tries every rotation of every
 * movable part, keeps a change if it scores better, and repeats until a round
 * changes nothing. Once a placement is acceptable, only acceptable changes are
 * kept. Returns the best acceptable placement, if any.
 */
function turnParts(
  start: readonly ComponentInstance[],
  movable: readonly number[],
  evaluate: (components: readonly ComponentInstance[]) => Score,
): { components: readonly ComponentInstance[]; value: number } | undefined {
  let state = start;
  let current = evaluate(state);
  for (let round = 0; round < TURN_ROUNDS; round++) {
    let changed = false;
    for (const i of movable) {
      const c = state[i] as ComponentInstance;
      for (const rotation of otherRotations(c)) {
        const candidate = [...state];
        candidate[i] = rotateInPlace(c, rotation);
        const result = evaluate(candidate);
        if (result.value < current.value - 1e-9 && (result.acceptable || !current.acceptable)) {
          state = candidate;
          current = result;
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      break;
    }
  }
  return current.acceptable ? { components: state, value: current.value } : undefined;
}

/** Placement as a string, to find variants that are the same. */
const placementKey = (components: readonly ComponentInstance[]) =>
  components.map((c) => `${c.id}@${c.position.col},${c.position.row}r${c.rotation}`).join(' ');

/**
 * Searches for placements of the components that need a smaller board or
 * fewer cuts and wires, without changing the circuit. Returns up to one
 * variant per preset; each is better than the user's layout (as it is, with
 * the user's own cuts and wires) in at least one of area, cuts, wires and
 * wire length, and worse in none of them (the area may grow with
 * `boardSize: 'grow'`). The one exception is "compact": a smaller board may
 * cost more cuts, wires and wire length there; without a smaller board, the
 * rule above holds for it too. Empty if nothing like that was found.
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
  const metricsBefore = layoutMetrics(doc);
  // Growing is asked for; with a kept size the area cannot change.
  const ignore: LayoutAspect[] = boardSize === 'shrink' ? [] : ['area'];
  const variants: PlacementVariant[] = [];
  const seen = new Set<string>([placementKey(doc.components)]);

  presets.forEach((preset, p) => {
    const preferred: PlacementWeights = PLACEMENT_PRESETS[preset];
    // The size stays as it is, so there is no area to save.
    const weights = boardSize === 'keep' ? { ...preferred, area: 0 } : preferred;
    const baseline: Baseline = {
      metrics: metricsBefore,
      ignore,
      areaFirst: AREA_FIRST.has(preset) && boardSize !== 'keep',
    };
    // Seeded by the preset itself, so a preset searched alone gives the same variant.
    const next = random(seed * 7919 + Object.keys(PLACEMENT_PRESETS).indexOf(preset));
    const evalId = counter();
    const evaluate = (components: readonly ComponentInstance[]) =>
      score(work, components, plan, weights, baseline, evalId);
    if (ROTATE_ONLY.has(preset)) {
      const turned = turnParts(plan.components, movable, evaluate);
      if (turned) {
        add(preset, baseline, turned.components);
      }
      return;
    }
    const initial = evaluate(plan.components);
    let state = plan.components;
    let current = initial.value;
    // Only placements that are worse in nothing can become the variant.
    let best: readonly ComponentInstance[] | undefined;
    let bestScore = Number.POSITIVE_INFINITY;
    const start = Math.max(0.05 * initial.value, 1);
    const end = start * 0.01;
    for (let step = 0; step < iterations; step++) {
      if (step % 25 === 0) {
        options.onProgress?.(p * iterations + step, presets.length * iterations);
      }
      const candidate = propose(state, movable, next);
      if (!candidate) {
        continue;
      }
      const { value, acceptable } = evaluate(candidate);
      const temperature = start * (end / start) ** (step / iterations);
      const accept =
        value <= current || next(1_000_000) / 1_000_000 < Math.exp((current - value) / temperature);
      if (accept) {
        state = candidate;
        current = value;
        if (acceptable && value < bestScore) {
          best = candidate;
          bestScore = value;
        }
      }
    }
    if (!best) {
      return;
    }
    // The annealing ends cold, but one more systematic look at the rotations often finds more.
    add(preset, baseline, turnParts(best, movable, evaluate)?.components ?? best);
  });
  options.onProgress?.(presets.length * iterations, presets.length * iterations);
  return variants;

  /** Routes and checks a placement found for `preset`, and keeps it as a variant if it passes. */
  function add(
    preset: PlacementPreset,
    baseline: Baseline,
    best: readonly ComponentInstance[],
  ): void {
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
    const metrics = layoutMetrics(final);
    if (!acceptableVariant(baseline, metrics)) {
      return;
    }
    seen.add(key);
    variants.push({
      preset,
      doc: final,
      metrics,
      moved: built.components.filter((c) => {
        const before = originals.get(c.id);
        return !before || before.rotation !== c.rotation || !samePos(before.position, c.position);
      }).length,
      rotated: built.components.filter((c) => {
        const before = originals.get(c.id);
        return before !== undefined && before.rotation !== c.rotation;
      }).length,
      split: built.split,
    });
  }
}
