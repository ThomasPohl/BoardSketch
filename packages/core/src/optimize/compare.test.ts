import { describe, expect, it } from 'vitest';
import { compareLayouts } from './compare';
import type { LayoutMetrics } from './metrics';

function metrics(overrides: Partial<LayoutMetrics>): LayoutMetrics {
  const base = {
    cols: 30,
    rows: 20,
    cuts: 10,
    wires: 6,
    topWires: 6,
    bottomWires: 0,
    wireLength: 20,
    ...overrides,
  };
  return { ...base, holes: base.cols * base.rows };
}

describe('compareLayouts', () => {
  it('lists savings, largest relative saving first, and the price paid', () => {
    const result = compareLayouts(
      metrics({}),
      metrics({ cols: 15, rows: 10, cuts: 8, wires: 7, topWires: 7 }),
    );
    expect(result.better.map((c) => c.aspect)).toEqual(['area', 'cuts']);
    expect(result.better[0]).toMatchObject({ before: 600, after: 150, delta: -450, ratio: -0.75 });
    expect(result.worse).toEqual([
      { aspect: 'wires', before: 6, after: 7, delta: 1, ratio: 1 / 6 },
    ]);
    expect(result.buildSteps).toEqual({ before: 16, after: 15 });
  });

  it('leaves out what did not change, and rounding noise in wire length', () => {
    const result = compareLayouts(metrics({}), metrics({ wireLength: 20.01 }));
    expect(result.better).toEqual([]);
    expect(result.worse).toEqual([]);
  });

  it('reports no ratio for an aspect that was zero before', () => {
    const result = compareLayouts(
      metrics({ wires: 0, topWires: 0, wireLength: 0 }),
      metrics({ wires: 2, topWires: 2, wireLength: 5 }),
    );
    expect(result.worse.map((c) => [c.aspect, c.ratio])).toEqual([
      ['wires', 0],
      ['wireLength', 0],
    ]);
  });
});
