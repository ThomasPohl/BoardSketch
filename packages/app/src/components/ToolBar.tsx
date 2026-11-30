import { isDualInline, type Side } from '@board-sketch/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExportImageDialog } from '../board/ExportImageDialog';
import { OptimizeDialog } from '../board/OptimizeDialog';
import { PrintDialog } from '../board/PrintBoard';
import { ImportNetlistButton } from '../board/ReferenceCheck';
import { fitView, zoomBy } from '../commands/zoom';
import { type Tool, uiStore, useUiStore } from '../store/uiStore';
import { Menu } from './Menu';

const TOOLS: readonly Exclude<Tool, 'place' | 'paste'>[] = ['select', 'cut', 'wire'];
const SIDES: readonly Side[] = ['top', 'bottom'];

export function ToolBar() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const view = useUiStore((s) => s.view);
  const wireSide = useUiStore((s) => s.wireSide);
  const placeFootprint = useUiStore((s) => s.placeFootprint);
  const autoCutIc = useUiStore((s) => s.autoCutIc);
  const ui = uiStore.getState();
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // The toolbar floats over the board. Its height goes to the canvas as
  // `--tools-height`, so the board starts below it and the column labels
  // (with their insert and delete buttons) stay reachable.
  useEffect(() => {
    const el = ref.current;
    const canvas = el?.parentElement;
    if (!el || !canvas || typeof ResizeObserver === 'undefined') {
      return;
    }
    const update = () => canvas.style.setProperty('--tools-height', `${el.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => {
      observer.disconnect();
      canvas.style.removeProperty('--tools-height');
    };
  }, []);

  return (
    <div ref={ref} className="tools" role="toolbar" aria-label={t('tool.label')}>
      <fieldset className="segmented" aria-label={t('tool.label')}>
        {TOOLS.map((id) => (
          <button
            key={id}
            type="button"
            className={tool === id ? 'active' : undefined}
            aria-pressed={tool === id}
            title={t(`tool.${id}Hint`)}
            onClick={() => ui.setTool(id)}
          >
            {t(`tool.${id}`)}
          </button>
        ))}
      </fieldset>
      {tool === 'wire' && (
        <select
          aria-label={t('inspector.wireSide')}
          value={wireSide}
          onChange={(e) => ui.setWireSide(e.target.value as Side)}
        >
          <option value="top">{t('wire.top')}</option>
          <option value="bottom">{t('wire.bottom')}</option>
        </select>
      )}
      {tool === 'place' && placeFootprint && isDualInline(placeFootprint) && (
        <label title={t('check.autoCutHint')}>
          <input
            type="checkbox"
            checked={autoCutIc}
            onChange={(e) => ui.setAutoCutIc(e.target.checked)}
          />{' '}
          {t('check.autoCut')}
        </label>
      )}
      <span className="divider" />
      <fieldset className="segmented" aria-label={t('board.view.label')}>
        {SIDES.map((side) => (
          <button
            key={side}
            type="button"
            className={view === side ? 'active' : undefined}
            aria-pressed={view === side}
            title={t(`board.view.${side}`)}
            onClick={() => ui.setView(side)}
          >
            {t(`board.view.${side}Short`)}
          </button>
        ))}
      </fieldset>
      <span className="divider" />
      <button
        type="button"
        title={t('tool.zoomOut')}
        aria-label={t('tool.zoomOut')}
        onClick={() => zoomBy(0.8)}
      >
        −
      </button>
      <button
        type="button"
        title={t('tool.zoomFit')}
        aria-label={t('tool.zoomFit')}
        onClick={fitView}
      >
        ⤢
      </button>
      <button
        type="button"
        title={t('tool.zoomIn')}
        aria-label={t('tool.zoomIn')}
        onClick={() => zoomBy(1.25)}
      >
        +
      </button>
      <span className="divider" />
      <ImportNetlistButton />
      <button type="button" title={t('optimize.buttonHint')} onClick={() => setOptimizing(true)}>
        {t('optimize.button')}
      </button>
      <Menu
        label={t('toolbar.export')}
        align="end"
        items={[
          {
            id: 'image',
            label: t('export.button'),
            title: t('export.buttonHint'),
            onSelect: () => setExporting(true),
          },
          {
            id: 'print',
            label: t('print.button'),
            title: t('print.buttonHint'),
            onSelect: () => setPrinting(true),
          },
        ]}
      />
      {exporting && <ExportImageDialog onClose={() => setExporting(false)} />}
      {printing && <PrintDialog onClose={() => setPrinting(false)} />}
      {optimizing && <OptimizeDialog onClose={() => setOptimizing(false)} />}
    </div>
  );
}
