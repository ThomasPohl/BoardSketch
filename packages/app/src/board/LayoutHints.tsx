import { checkLayout, type LayoutHint } from '@board-sketch/core';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { documentStore, useDocument } from '../store/documentStore';

/** Layout checks of the board (forgotten cuts …); a click selects the affected part. */
export function LayoutHints() {
  const { t } = useTranslation();
  const doc = useDocument();
  const hints = useMemo(() => checkLayout(doc), [doc]);
  if (hints.length === 0) {
    return null;
  }
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const text = (h: LayoutHint) =>
    t(`check.${h.kind}`, {
      component: designators.get(h.componentId) ?? '?',
      pins: h.pinIds.join('/'),
    });
  return (
    <details className="sch-warnings board-hints">
      <summary>{t('check.hints', { count: hints.length })}</summary>
      <ul>
        {hints.map((h) => (
          <li key={`${h.kind}|${h.componentId}|${h.pinIds.join(',')}`}>
            <button
              type="button"
              className="link"
              onClick={() =>
                documentStore
                  .getState()
                  .select({ components: [h.componentId], wires: [], cuts: [] })
              }
            >
              {text(h)}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
