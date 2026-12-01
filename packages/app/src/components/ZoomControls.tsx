import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Zoom out, fit and zoom in as one group, the same in the board and the schematic. */
export function ZoomControls({
  onZoomOut,
  onFit,
  onZoomIn,
}: {
  onZoomOut: () => void;
  onFit: () => void;
  onZoomIn: () => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="button-group" aria-label={t('tool.zoom')}>
      <button
        type="button"
        className="icon"
        title={t('tool.zoomIn')}
        aria-label={t('tool.zoomIn')}
        onClick={onZoomIn}
      >
        <ZoomIn aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon"
        title={t('tool.zoomFit')}
        aria-label={t('tool.zoomFit')}
        onClick={onFit}
      >
        <Maximize aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon"
        title={t('tool.zoomOut')}
        aria-label={t('tool.zoomOut')}
        onClick={onZoomOut}
      >
        <ZoomOut aria-hidden="true" />
      </button>
    </fieldset>
  );
}
