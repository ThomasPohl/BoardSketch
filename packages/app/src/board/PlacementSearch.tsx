import { type BoardSizeMode, derive, type PlacementVariant } from '@board-sketch/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fitView } from '../commands/zoom';
import { documentStore, useDocument, useDocumentStore } from '../store/documentStore';
import { boardSvg } from './exportImage';
import { type PlacementRun, runPlacementSearch } from './placementSearch';

const EFFORTS = { quick: 400, normal: 1000, thorough: 2500 } as const;
type Effort = keyof typeof EFFORTS;

const BOARD_SIZES: readonly BoardSizeMode[] = ['shrink', 'keep', 'grow'];

/** Width of the preview next to the dialog, in pixels. */
const PREVIEW_WIDTH = 340;

type State =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly share: number }
  | { readonly status: 'failed' }
  | { readonly status: 'done'; readonly variants: readonly PlacementVariant[] };

/** Where the preview of a variant is shown. */
interface Preview {
  readonly index: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

/** The variant as an image URL, drawn like the exported board. */
function previewUrl(variant: PlacementVariant, title: string): string {
  const svg = boardSvg(variant.doc, derive(variant.doc), {
    title,
    side: 'top',
    coordinates: false,
    labels: true,
    highlight: null,
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Placement search in the optimize dialog: parts are moved, the circuit stays the same. */
export function PlacementSearch({ onApplied }: { onApplied: () => void }) {
  const { t } = useTranslation();
  const doc = useDocument();
  const selected = useDocumentStore((s) => s.selection.components);
  const [effort, setEffort] = useState<Effort>('normal');
  const [boardSize, setBoardSize] = useState<BoardSizeMode>('shrink');
  const [splitConnectors, setSplitConnectors] = useState(false);
  const [keepSelected, setKeepSelected] = useState(true);
  const [state, setState] = useState<State>({ status: 'idle' });
  const [preview, setPreview] = useState<Preview | null>(null);
  const run = useRef<PlacementRun | null>(null);
  /** The document the variants belong to. */
  const searched = useRef(doc);

  // A search that is still running when the dialog closes is of no use.
  useEffect(() => () => run.current?.cancel(), []);

  // Breaking parts apart would no longer match the designators of a loaded netlist.
  const splitAllowed = doc.reference === undefined;
  const hasFixed = doc.components.some((c) => c.fixed);

  const start = () => {
    searched.current = doc;
    setPreview(null);
    setState({ status: 'running', share: 0 });
    const search = runPlacementSearch(
      doc,
      {
        locked: keepSelected ? selected : [],
        iterations: EFFORTS[effort],
        boardSize,
        splitConnectors: splitConnectors && splitAllowed,
      },
      (share) => setState({ status: 'running', share }),
    );
    run.current = search;
    search.result.then(
      (variants) => setState({ status: 'done', variants }),
      () => setState({ status: 'failed' }),
    );
  };

  const stop = () => {
    run.current?.cancel();
    setState({ status: 'idle' });
  };

  const apply = (variant: PlacementVariant) => {
    // The dialog is modal, so the document cannot have changed; check anyway.
    if (documentStore.getState().history.present !== searched.current) {
      setState({ status: 'idle' });
      return;
    }
    documentStore.getState().apply(() => variant.doc);
    fitView();
    onApplied();
  };

  /** Shows the preview of a variant next to the dialog, beside the row that was pointed at. */
  const showPreview = (index: number, row: HTMLElement) => {
    const rect = row.getBoundingClientRect();
    const dialog = row.closest('dialog')?.getBoundingClientRect();
    const width = Math.min(PREVIEW_WIDTH, window.innerWidth - 16);
    let left = (dialog?.right ?? rect.right) + 12;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, (dialog?.left ?? rect.left) - 12 - width);
    }
    const top = Math.max(8, Math.min(rect.top - 20, window.innerHeight - width - 16));
    setPreview({ index, left, top, width });
  };

  const variants = state.status === 'done' ? state.variants : [];
  const shown = preview ? variants[preview.index] : undefined;
  const url = useMemo(
    () => (shown ? previewUrl(shown, t(`optimize.preset.${shown.preset}`)) : undefined),
    [shown, t],
  );

  const running = state.status === 'running';
  return (
    <fieldset className="placement-search">
      <legend>{t('optimize.placement')}</legend>
      <p>{t('optimize.placementIntro')}</p>
      <label className="field">
        <span>{t('optimize.boardSize')}</span>
        <select
          value={boardSize}
          disabled={running}
          onChange={(e) => setBoardSize(e.target.value as BoardSizeMode)}
        >
          {BOARD_SIZES.map((size) => (
            <option key={size} value={size}>
              {t(`optimize.boardSizeMode.${size}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('optimize.effort')}</span>
        <select
          value={effort}
          disabled={running}
          onChange={(e) => setEffort(e.target.value as Effort)}
        >
          {(Object.keys(EFFORTS) as Effort[]).map((e) => (
            <option key={e} value={e}>
              {t(`optimize.effortLevel.${e}`)}
            </option>
          ))}
        </select>
      </label>
      <label title={splitAllowed ? t('optimize.splitHint') : t('optimize.splitUnavailable')}>
        <input
          type="checkbox"
          checked={splitConnectors && splitAllowed}
          disabled={running || !splitAllowed}
          onChange={(e) => setSplitConnectors(e.target.checked)}
        />{' '}
        {t('optimize.split')}
      </label>
      <label title={selected.length === 0 ? t('optimize.keepSelectedHint') : undefined}>
        <input
          type="checkbox"
          checked={keepSelected && selected.length > 0}
          disabled={running || selected.length === 0}
          onChange={(e) => setKeepSelected(e.target.checked)}
        />{' '}
        {t('optimize.keepSelected')}
      </label>
      {hasFixed && <p className="hint">{t('optimize.fixedNote')}</p>}
      {running ? (
        <div className="placement-progress">
          <progress value={state.share} max={1} />
          <button type="button" onClick={stop}>
            {t('optimize.stop')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={start}>
          {t('optimize.search')}
        </button>
      )}
      {state.status === 'failed' && <p className="warning">{t('optimize.searchFailed')}</p>}
      {state.status === 'done' && variants.length === 0 && <p>{t('optimize.noVariant')}</p>}
      {variants.length > 0 && (
        <ul className="placement-variants">
          {variants.map((v, i) => (
            <li key={v.preset}>
              <button
                type="button"
                className="placement-variant"
                title={t('optimize.useVariant')}
                onClick={() => apply(v)}
                onMouseEnter={(e) => showPreview(i, e.currentTarget)}
                onMouseLeave={() => setPreview(null)}
                onFocus={(e) => showPreview(i, e.currentTarget)}
                onBlur={() => setPreview(null)}
              >
                <strong>{t(`optimize.preset.${v.preset}`)}</strong>
                <span>
                  {t('optimize.variantSummary', {
                    cols: v.metrics.cols,
                    rows: v.metrics.rows,
                    cuts: v.metrics.cuts,
                    wires: v.metrics.wires,
                    moved: v.moved,
                  })}
                  {v.split > 0 && t('optimize.variantSplit', { count: v.split })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {preview && url && (
        <div
          className="variant-preview"
          style={{ left: preview.left, top: preview.top, width: preview.width }}
        >
          <img src={url} alt={t('optimize.previewAlt')} />
        </div>
      )}
    </fieldset>
  );
}
