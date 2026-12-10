import { isDualInline, takesSolderBlobs } from '@board-sketch/core';
import {
  Droplet,
  FlipHorizontal2,
  type LucideIcon,
  MousePointer2,
  Scissors,
  Spline,
  WandSparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptimizeDialog } from '../board/OptimizeDialog';
import { fitView, zoomBy } from '../commands/zoom';
import { zoomSchematic } from '../schematic/schematicCamera';
import { useSchematic } from '../store/derived';
import { useDocumentStore } from '../store/documentStore';
import { LABEL_FROM_PINS, type Tool, uiStore, useUiStore } from '../store/uiStore';
import { ZoomControls } from './ZoomControls';

type RailTool = Exclude<Tool, 'place' | 'paste'>;

const TOOLS: readonly { readonly id: RailTool; readonly Icon: LucideIcon }[] = [
  { id: 'select', Icon: MousePointer2 },
  { id: 'cut', Icon: Scissors },
  { id: 'wire', Icon: Spline },
  { id: 'blob', Icon: Droplet },
];

/**
 * The column left of the canvas: everything that acts on the drawing area
 * (tools, side of the board, zoom). Header = document, rail = canvas,
 * inspector = selection.
 */
export function BoardRail() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const view = useUiStore((s) => s.view);
  const assembly = useUiStore((s) => s.assembly);
  const ui = uiStore.getState();
  const [optimizing, setOptimizing] = useState(false);
  const bottom = view === 'bottom';
  // Breadboards are not soldered: no solder blobs there.
  const blobs = useDocumentStore((s) => takesSolderBlobs(s.history.present.board));
  useEffect(() => {
    if (!blobs && tool === 'blob') {
      uiStore.getState().setTool('select');
    }
  }, [blobs, tool]);
  return (
    <div
      className="tool-rail"
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('tool.label')}
    >
      {!assembly && (
        <>
          <fieldset className="rail-group" aria-label={t('tool.label')}>
            {TOOLS.map(({ id, Icon }) => (
              <button
                key={id}
                type="button"
                className={tool === id ? 'icon active' : 'icon'}
                aria-pressed={tool === id}
                aria-label={t(`tool.${id}`)}
                title={t(id === 'blob' && !blobs ? 'tool.blobUnavailable' : `tool.${id}Hint`)}
                disabled={id === 'blob' && !blobs}
                onClick={() => ui.setTool(id)}
              >
                <Icon aria-hidden="true" />
              </button>
            ))}
          </fieldset>
          <hr />
          <button
            type="button"
            className="icon"
            aria-label={t('optimize.button')}
            title={t('optimize.buttonHint')}
            onClick={() => setOptimizing(true)}
          >
            <WandSparkles aria-hidden="true" />
          </button>
        </>
      )}
      <span className="spacer" />
      <button
        type="button"
        className={bottom ? 'icon active' : 'icon'}
        aria-pressed={bottom}
        aria-label={t('board.view.bottom')}
        title={t('board.view.bottom')}
        onClick={() => ui.setView(bottom ? 'top' : 'bottom')}
      >
        <FlipHorizontal2 aria-hidden="true" />
      </button>
      <hr />
      <ZoomControls onZoomOut={() => zoomBy(0.8)} onFit={fitView} onZoomIn={() => zoomBy(1.25)} />
      {optimizing && <OptimizeDialog onClose={() => setOptimizing(false)} />}
    </div>
  );
}

/** The schematic has no tools, only zoom. */
export function SchematicRail() {
  const { t } = useTranslation();
  const layout = useSchematic();
  return (
    <div
      className="tool-rail"
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('tool.zoom')}
    >
      <span className="spacer" />
      <ZoomControls
        onZoomOut={() => zoomSchematic(layout.bounds, 0.8)}
        onFit={() => uiStore.getState().setSchematicCamera(null)}
        onZoomIn={() => zoomSchematic(layout.bounds, 1.25)}
      />
    </div>
  );
}

/**
 * Options of the active tool or view, floating at the bottom left of the
 * canvas and only there while there is something to set.
 */
export function CanvasOptions() {
  const { t } = useTranslation();
  const mainView = useUiStore((s) => s.mainView);
  const tool = useUiStore((s) => s.tool);
  const placeFootprint = useUiStore((s) => s.placeFootprint);
  const autoCutIc = useUiStore((s) => s.autoCutIc);
  const labelFromPins = useUiStore((s) => s.labelFromPins);
  const ui = uiStore.getState();

  if (mainView === 'schematic') {
    return (
      <div className="canvas-options">
        <label title={t('schematic.labelsHint')}>
          {t('schematic.labels')}{' '}
          <select
            value={String(labelFromPins)}
            onChange={(e) => ui.setLabelFromPins(Number(e.target.value))}
          >
            {LABEL_FROM_PINS.map((n) => (
              <option key={n} value={String(n)}>
                {Number.isFinite(n) ? t('schematic.labelsFrom', { n }) : t('schematic.labelsNever')}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  }
  if (tool === 'place' && placeFootprint && isDualInline(placeFootprint)) {
    return (
      <div className="canvas-options">
        <label title={t('check.autoCutHint')}>
          <input
            type="checkbox"
            checked={autoCutIc}
            onChange={(e) => ui.setAutoCutIc(e.target.checked)}
          />{' '}
          {t('check.autoCut')}
        </label>
      </div>
    );
  }
  return null;
}
