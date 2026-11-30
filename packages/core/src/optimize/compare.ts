import type { LayoutMetrics } from './metrics';

/*
 * Why one layout is better than another: the measured differences, so a
 * front end can explain an optimization result instead of only showing the
 * new numbers. No texts here; the app words them.
 */

/** What a layout is judged by; for every aspect, smaller is better. */
export const LAYOUT_ASPECTS = ['area', 'cuts', 'wires', 'wireLength'] as const;

export type LayoutAspect = (typeof LAYOUT_ASPECTS)[number];

export interface AspectChange {
  readonly aspect: LayoutAspect;
  readonly before: number;
  readonly after: number;
  /** `after - before`; negative means better. */
  readonly delta: number;
  /** `delta / before`, e.g. -0.25 for a quarter less; 0 if `before` is 0. */
  readonly ratio: number;
}

export interface LayoutComparison {
  /** Aspects that got smaller, largest relative saving first. */
  readonly better: readonly AspectChange[];
  /** Aspects that got larger: the price paid for `better`. */
  readonly worse: readonly AspectChange[];
  /** Cuts plus wires before and after: every one is a step when building the board. */
  readonly buildSteps: { readonly before: number; readonly after: number };
}

/** Changes in wire length below this (in hole steps) are rounding, not a difference. */
const LENGTH_TOLERANCE = 0.05;

const value = (m: LayoutMetrics, aspect: LayoutAspect): number =>
  aspect === 'area' ? m.holes : m[aspect];

/** Aspects a caller may leave out of `isImprovement`, e.g. the area when the board may grow. */
export interface ImprovementOptions {
  readonly ignore?: readonly LayoutAspect[];
}

/**
 * Whether `after` is worth proposing instead of `before`: better in at least
 * one aspect and worse in none. Savings in one aspect never pay for a loss in
 * another, so a proposal is never worse than what the user has.
 */
export function isImprovement(
  before: LayoutMetrics,
  after: LayoutMetrics,
  options: ImprovementOptions = {},
): boolean {
  const ignore = new Set(options.ignore ?? []);
  const { better, worse } = compareLayouts(before, after);
  return worse.every((c) => ignore.has(c.aspect)) && better.some((c) => !ignore.has(c.aspect));
}

/** Compares two layouts aspect by aspect; unchanged aspects are left out. */
export function compareLayouts(before: LayoutMetrics, after: LayoutMetrics): LayoutComparison {
  const changes = LAYOUT_ASPECTS.flatMap((aspect): AspectChange[] => {
    const from = value(before, aspect);
    const to = value(after, aspect);
    const delta = to - from;
    const tolerance = aspect === 'wireLength' ? LENGTH_TOLERANCE : 0;
    if (Math.abs(delta) <= tolerance) {
      return [];
    }
    return [{ aspect, before: from, after: to, delta, ratio: from === 0 ? 0 : delta / from }];
  });
  const byRatio = (a: AspectChange, b: AspectChange) => a.ratio - b.ratio;
  return {
    better: changes.filter((c) => c.delta < 0).sort(byRatio),
    worse: changes.filter((c) => c.delta > 0).sort((a, b) => byRatio(b, a)),
    buildSteps: { before: before.cuts + before.wires, after: after.cuts + after.wires },
  };
}
