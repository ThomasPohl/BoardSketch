import { GRID_PITCH_MM } from '@board-sketch/core';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { projectName } from '../file/fileActions';
import { fileStore } from '../file/fileStore';
import { useDerived } from '../store/derived';
import { useDocument } from '../store/documentStore';
import { boardSvg, imageBounds } from './exportImage';

/** Which sheets to print. */
export type PrintPreset = 'cut' | 'assembly' | 'both';
export const PRINT_PRESETS: readonly PrintPreset[] = ['both', 'cut', 'assembly'];

/** Length of the printed calibration ruler. */
export const RULER_MM = 50;

/** A 50 mm ruler with 1 mm ticks, drawn in millimetres so it prints at true size. */
function Ruler() {
  const ticks = Array.from({ length: RULER_MM + 1 }, (_, i) => i);
  return (
    <svg
      className="print-ruler"
      width={`${RULER_MM + 2}mm`}
      height="8mm"
      viewBox={`-1 0 ${RULER_MM + 2} 8`}
      role="img"
    >
      <title>{`${RULER_MM} mm`}</title>
      <line x1={0} y1={0.2} x2={RULER_MM} y2={0.2} stroke="#000" strokeWidth={0.2} />
      {ticks.map((i) => (
        <line
          key={i}
          x1={i}
          y1={0.2}
          x2={i}
          y2={i % 10 === 0 ? 4 : i % 5 === 0 ? 3 : 2}
          stroke="#000"
          strokeWidth={0.15}
        />
      ))}
      {ticks
        .filter((i) => i % 10 === 0)
        .map((i) => (
          <text key={i} x={i} y={7} fontSize={2.4} textAnchor="middle" fill="#000">
            {i}
          </text>
        ))}
    </svg>
  );
}

const dataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * The printed sheets, rendered into `body` only while printing. Boards are
 * images with their size in `mm`, so the browser prints them at 1:1 as long
 * as the print dialog does not scale the page.
 */
function PrintSheet({
  preset,
  coordinates,
  onDone,
}: {
  preset: PrintPreset;
  coordinates: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const doc = useDocument();
  const model = useDerived();
  const ref = useRef<HTMLDivElement>(null);
  // Keep the effect from re-running (and printing again) when the parent re-renders.
  const done = useRef(onDone);
  done.current = onDone;
  const b = imageBounds(doc);
  const size = { width: `${b.w * GRID_PITCH_MM}mm`, height: `${b.h * GRID_PITCH_MM}mm` };
  const title = projectName(fileStore.getState()) ?? t('file.untitled');
  const contents: readonly ('cut' | 'assembly')[] =
    preset === 'both' ? ['cut', 'assembly'] : [preset];
  const sheets = contents.map((content) => ({
    id: content,
    src: dataUrl(
      boardSvg(doc, model, {
        title,
        content,
        // The cut sheet is seen from the copper side, so it is mirrored like the board view.
        side: content === 'cut' ? 'bottom' : 'top',
        coordinates,
        labels: content === 'assembly',
        highlight: null,
      }),
    ),
  }));

  useEffect(() => {
    let cancelled = false;
    const images = Array.from(ref.current?.querySelectorAll('img') ?? []);
    const finish = () => done.current();
    window.addEventListener('afterprint', finish, { once: true });
    void Promise.all(images.map((img) => img.decode().catch(() => undefined))).then(() => {
      if (!cancelled) {
        window.print();
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener('afterprint', finish);
    };
  }, []);

  return createPortal(
    <div className="print-sheet" ref={ref}>
      {sheets.map((s) => (
        <section key={s.id} className="print-page">
          <h1>
            {title} – {t(`print.${s.id}`)}
          </h1>
          <p>{t(`print.${s.id}Hint`)}</p>
          <img src={s.src} alt={t(`print.${s.id}`)} style={size} />
          <Ruler />
          <p className="print-check">{t('print.check', { mm: RULER_MM })}</p>
        </section>
      ))}
    </div>,
    document.body,
  );
}

/** Print options; printing itself uses the browser's print dialog. */
export function PrintDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [preset, setPreset] = useState<PrintPreset>('both');
  const [coordinates, setCoordinates] = useState(true);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  if (printing) {
    return <PrintSheet preset={preset} coordinates={coordinates} onDone={onClose} />;
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-image"
      aria-labelledby="print-title"
      onClose={onClose}
    >
      <h2 id="print-title">{t('print.title')}</h2>
      <fieldset>
        <legend>{t('print.sheets')}</legend>
        {PRINT_PRESETS.map((p) => (
          <label key={p}>
            <input
              type="radio"
              name="print-preset"
              checked={preset === p}
              onChange={() => setPreset(p)}
            />{' '}
            {t(`print.preset.${p}`)}
          </label>
        ))}
      </fieldset>
      <label>
        <input
          type="checkbox"
          checked={coordinates}
          onChange={(e) => setCoordinates(e.target.checked)}
        />{' '}
        {t('export.coordinates')}
      </label>
      <p className="hint">{t('print.scaleHint')}</p>
      <div className="actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t('export.cancel')}
        </button>
        <button type="button" onClick={() => setPrinting(true)}>
          {t('print.print')}
        </button>
      </div>
    </dialog>
  );
}
