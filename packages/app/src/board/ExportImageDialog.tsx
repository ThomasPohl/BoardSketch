import type { Side } from '@board-sketch/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { downloadBlob, downloadText, projectName } from '../file/fileActions';
import { fileStore } from '../file/fileStore';
import { useDerived } from '../store/derived';
import { useDocument } from '../store/documentStore';
import { useUiStore } from '../store/uiStore';
import {
  boardPng,
  boardSvg,
  DEFAULT_IMAGE_OPTIONS,
  imageFileName,
  PNG_SCALES,
  type PngScale,
} from './exportImage';

type Format = 'svg' | 'png';

/** Options and download of the board as an SVG or PNG image. */
export function ExportImageDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doc = useDocument();
  const model = useDerived();
  const view = useUiStore((s) => s.view);
  const pinned = useUiStore((s) => s.pinned);
  const [format, setFormat] = useState<Format>('svg');
  const [side, setSide] = useState<Side>(view);
  const [coordinates, setCoordinates] = useState(DEFAULT_IMAGE_OPTIONS.coordinates);
  const [labels, setLabels] = useState(DEFAULT_IMAGE_OPTIONS.labels);
  const [highlight, setHighlight] = useState(false);
  const [scale, setScale] = useState<PngScale>(2);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const download = async () => {
    const project = projectName(fileStore.getState()) ?? t('file.defaultName');
    const options = {
      title: project,
      side,
      coordinates,
      labels,
      highlight: highlight ? pinned : null,
    };
    const svg = boardSvg(doc, model, options);
    if (format === 'svg') {
      downloadText(imageFileName(project, side, 'svg'), svg, 'image/svg+xml');
      dialogRef.current?.close();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const png = await boardPng(svg, doc, scale, transparent ? 'transparent' : 'white');
      downloadBlob(imageFileName(project, side, 'png'), png);
      dialogRef.current?.close();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="export-image"
      aria-labelledby="export-image-title"
      onClose={onClose}
    >
      <h2 id="export-image-title">{t('export.title')}</h2>
      <fieldset>
        <legend>{t('export.format')}</legend>
        {(['svg', 'png'] as const).map((f) => (
          <label key={f}>
            <input
              type="radio"
              name="export-format"
              checked={format === f}
              onChange={() => setFormat(f)}
            />{' '}
            {t(`export.${f}`)}
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span>{t('board.view.label')}</span>
        <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
          <option value="top">{t('board.view.top')}</option>
          <option value="bottom">{t('board.view.bottom')}</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={coordinates}
          onChange={(e) => setCoordinates(e.target.checked)}
        />{' '}
        {t('export.coordinates')}
      </label>
      <label>
        <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />{' '}
        {t('export.labels')}
      </label>
      <label title={pinned ? undefined : t('export.highlightHint')}>
        <input
          type="checkbox"
          checked={highlight && pinned !== null}
          disabled={pinned === null}
          onChange={(e) => setHighlight(e.target.checked)}
        />{' '}
        {t('export.highlight')}
      </label>
      {format === 'png' && (
        <>
          <label className="field">
            <span>{t('export.resolution')}</span>
            <select value={scale} onChange={(e) => setScale(Number(e.target.value) as PngScale)}>
              {PNG_SCALES.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={transparent}
              onChange={(e) => setTransparent(e.target.checked)}
            />{' '}
            {t('export.transparent')}
          </label>
        </>
      )}
      {failed && <p className="warning">{t('export.failed')}</p>}
      <div className="actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t('export.cancel')}
        </button>
        <button type="button" disabled={busy} onClick={() => void download()}>
          {t('export.download')}
        </button>
      </div>
    </dialog>
  );
}
