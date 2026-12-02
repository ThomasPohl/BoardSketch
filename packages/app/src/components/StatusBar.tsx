import { holeLabel, libraryOf, netAt } from '@board-sketch/core';
import { useTranslation } from 'react-i18next';
import { footprintName } from '../i18n/names';
import { useDerived } from '../store/derived';
import { useDocument } from '../store/documentStore';
import { useUiStore } from '../store/uiStore';

/** Board size, the net under the pointer (or what the current tool does) and conflicts. */
export function StatusBar() {
  const { t } = useTranslation();
  const doc = useDocument();
  const model = useDerived();
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const tool = useUiStore((s) => s.tool);
  const placeFootprint = useUiStore((s) => s.placeFootprint);

  const hole = pinned ?? hover;
  const net = hole ? netAt(model, hole) : undefined;
  const designators = new Map(doc.components.map((c) => [c.id, c.designator]));
  const pins = (net?.pins ?? [])
    .map((p) => `${designators.get(p.componentId) ?? '?'}.${p.pinId}`)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  let netText = t('status.noHole');
  if (tool === 'place' && placeFootprint) {
    netText = `${t('tool.place')}: ${footprintName(t, placeFootprint, libraryOf(doc))} · ${t('tool.rotateHint')}`;
  } else if (tool === 'paste') {
    netText = `${t('tool.paste')} · ${t('tool.pasteHint')}`;
  } else if (hole) {
    const where = t('status.hole', { label: holeLabel(hole) });
    const what =
      pins.length > 0 ? t('status.net', { pins: pins.join(', ') }) : t('status.netEmpty');
    netText = `${where} · ${what}${pinned ? ` ${t('status.pinned')}` : ''}`;
  }

  return (
    <footer className="statusbar">
      <span>{t('board.size', { cols: doc.board.cols, rows: doc.board.rows })}</span>
      <span className="status-net">{netText}</span>
      <span className={model.conflicts.length > 0 ? 'status-conflicts' : undefined}>
        {t('status.conflicts', { count: model.conflicts.length })}
      </span>
    </footer>
  );
}
