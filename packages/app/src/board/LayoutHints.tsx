import { HINT_LEVEL, type LayoutHint } from '@board-sketch/core';
import { useTranslation } from 'react-i18next';
import { useLayoutHints } from '../store/derived';
import { documentStore, useDocument } from '../store/documentStore';

const hintKey = (h: LayoutHint) =>
  [h.kind, h.componentId, h.otherComponentId, h.pinIds?.join(','), h.wireId, h.cutId].join('|');

/** Selects the item a hint is about. */
function focus(h: LayoutHint) {
  documentStore.getState().select({
    components: [h.componentId, h.otherComponentId].filter((id): id is string => id !== undefined),
    wires: h.wireId ? [h.wireId] : [],
    cuts: h.cutId ? [h.cutId] : [],
  });
}

/** Layout checks of the board (forgotten cuts, waste …); a click selects the affected item. */
export function LayoutHints() {
  const { t } = useTranslation();
  const doc = useDocument();
  const hints = useLayoutHints();
  if (hints.length === 0) {
    return null;
  }
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const text = (h: LayoutHint) =>
    t(`check.${h.kind}`, {
      component: h.componentId ? (designators.get(h.componentId) ?? '?') : '',
      other: h.otherComponentId ? (designators.get(h.otherComponentId) ?? '?') : '',
      pins: h.pinIds?.join('/') ?? '',
    });
  return (
    <details className="sch-warnings board-hints">
      <summary>{t('check.hints', { count: hints.length })}</summary>
      <ul>
        {hints.map((h) => (
          <li key={hintKey(h)} className={`hint-${HINT_LEVEL[h.kind]}`}>
            <button type="button" className="link" onClick={() => focus(h)}>
              {text(h)}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
