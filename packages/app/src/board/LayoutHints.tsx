import {
  type BoardDocument,
  HINT_LEVEL,
  holeLabel,
  type LayoutHint,
  selectionBounds,
} from '@board-sketch/core';
import { useTranslation } from 'react-i18next';
import { useLayoutHints } from '../store/derived';
import { documentStore, useDocument } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { revealRect } from './camera';

const hintKey = (h: LayoutHint) =>
  [h.kind, h.componentId, h.otherComponentId, h.pinIds?.join(','), h.wireId, h.cutId].join('|');

/**
 * Selects the item a hint is about, scrolls it into view and marks it for a
 * moment, so it can be found even under parts or on the other board side.
 */
function focus(h: LayoutHint) {
  const documents = documentStore.getState();
  const selection = {
    components: [h.componentId, h.otherComponentId].filter((id): id is string => id !== undefined),
    wires: h.wireId ? [h.wireId] : [],
    cuts: h.cutId ? [h.cutId] : [],
  };
  documents.select(selection);
  const doc = documents.history.present;
  const rect = selectionBounds(doc, selection);
  if (rect) {
    const ui = uiStore.getState();
    ui.setCamera(revealRect(doc.board, ui.camera, rect, ui.view === 'bottom'));
    ui.showFocus(rect);
  }
}

/** Where a wire or cut hint is, e.g. "D6–D7"; empty for other hints. */
function holesOf(doc: BoardDocument, h: LayoutHint): string {
  const wire = h.wireId ? doc.wires.find((w) => w.id === h.wireId) : undefined;
  if (wire) {
    return `${holeLabel(wire.from)}–${holeLabel(wire.to)}`;
  }
  const cut = h.cutId ? doc.cuts.find((c) => c.id === h.cutId) : undefined;
  return cut ? holeLabel(cut.at) : '';
}

/** Translation key: solder blobs get their own wording. */
function textKey(doc: BoardDocument, h: LayoutHint) {
  const blob = h.kind === 'redundant-wire' && doc.wires.some((w) => w.id === h.wireId && w.blob);
  return blob ? ('check.redundant-blob' as const) : (`check.${h.kind}` as const);
}

/** Layout checks of the board (forgotten cuts, waste …); a click shows the affected item. */
export function LayoutHints() {
  const { t } = useTranslation();
  const doc = useDocument();
  const hints = useLayoutHints();
  if (hints.length === 0) {
    return null;
  }
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const text = (h: LayoutHint) =>
    t(textKey(doc, h), {
      component: h.componentId ? (designators.get(h.componentId) ?? '?') : '',
      other: h.otherComponentId ? (designators.get(h.otherComponentId) ?? '?') : '',
      pins: h.pinIds?.join('/') ?? '',
      holes: holesOf(doc, h),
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
