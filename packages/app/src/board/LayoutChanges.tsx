import {
  type AspectChange,
  GRID_PITCH_MM,
  type LayoutComparison,
  type LayoutMetrics,
} from '@board-sketch/core';
import { useTranslation } from 'react-i18next';

const size = (m: LayoutMetrics) => `${m.cols} × ${m.rows}`;

/**
 * One change as a short phrase, e.g. "Board 75 % smaller (30 × 20 → 15 × 10)"
 * or "2 cuts fewer".
 */
function useChangeText() {
  const { t, i18n } = useTranslation();
  const cm = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  return (change: AspectChange, before: LayoutMetrics, after: LayoutMetrics): string => {
    const direction = change.delta < 0 ? 'less' : 'more';
    const count = Math.abs(change.delta);
    switch (change.aspect) {
      case 'area':
        return t(`optimize.change.area.${direction}`, {
          percent: Math.max(1, Math.round(Math.abs(change.ratio) * 100)),
          from: size(before),
          to: size(after),
        });
      case 'wireLength':
        return t(`optimize.change.wireLength.${direction}`, {
          cm: cm.format((count * GRID_PITCH_MM) / 10),
        });
      default:
        return t(`optimize.change.${change.aspect}.${direction}`, { count });
    }
  };
}

/** What got better (and what got worse) between two layouts, as a row of chips. */
export function LayoutChanges({
  comparison,
  before,
  after,
}: {
  comparison: LayoutComparison;
  before: LayoutMetrics;
  after: LayoutMetrics;
}) {
  const text = useChangeText();
  const chip = (change: AspectChange, kind: 'better' | 'worse') => (
    <span key={change.aspect} className={`layout-change ${kind}`}>
      {text(change, before, after)}
    </span>
  );
  return (
    // Spans, not a list: this sits inside the button of a variant.
    <span className="layout-changes">
      {comparison.better.map((c) => chip(c, 'better'))}
      {comparison.worse.map((c) => chip(c, 'worse'))}
    </span>
  );
}
