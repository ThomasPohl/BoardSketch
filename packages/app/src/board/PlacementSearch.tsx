import {
  type BoardDocument,
  type BoardSizeMode,
  cleanupLayout,
  compareLayouts,
  derive,
  type LayoutMetrics,
  layoutMetrics,
  type PlacementVariant,
} from '@board-sketch/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fitView } from '../commands/zoom';
import { documentStore, useDocument, useDocumentStore } from '../store/documentStore';
import { boardSvg } from './exportImage';
import { LayoutChanges } from './LayoutChanges';
import { type PlacementRun, runPlacementSearch } from './placementSearch';
import { previewColumn, previewTop } from './previewPosition';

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
  readonly width: number;
  /** Top of the row that was pointed at; the preview is moved up from there if needed. */
  readonly rowTop: number;
}

/** What a variant can be the best of among all variants found. */
const BEST_OF = {
  area: (m: LayoutMetrics) => m.holes,
  buildSteps: (m: LayoutMetrics) => m.cuts + m.wires,
  wireLength: (m: LayoutMetrics) => m.wireLength,
} as const;
type BestOf = keyof typeof BEST_OF;

/** For every variant, what it is clearly the best of (no tie with another variant). */
function bestOf(variants: readonly PlacementVariant[]): BestOf[][] {
  return variants.map((v, i) =>
    variants.length < 2
      ? []
      : (Object.keys(BEST_OF) as BestOf[]).filter((key) => {
          const value = BEST_OF[key](v.metrics);
          return variants.every((o, k) => k === i || BEST_OF[key](o.metrics) > value + 1e-9);
        }),
  );
}

/** A board as an image URL, drawn like the exported board. */
function previewUrl(doc: BoardDocument, title: string): string {
  const svg = boardSvg(doc, derive(doc), {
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
  const previewBox = useRef<HTMLDivElement>(null);
  const run = useRef<PlacementRun | null>(null);
  /** The document the variants belong to. */
  const searched = useRef(doc);
  /** The board size mode the variants were searched with. */
  const searchedSize = useRef(boardSize);

  // A search that is still running when the dialog closes is of no use.
  useEffect(() => () => run.current?.cancel(), []);

  // Breaking parts apart would no longer match the designators of a loaded netlist.
  const splitAllowed = doc.reference === undefined;
  const hasFixed = doc.components.some((c) => c.fixed);

  const start = () => {
    searched.current = doc;
    searchedSize.current = boardSize;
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
    const dialog = row.closest('dialog')?.getBoundingClientRect() ?? rect;
    const { left, width } = previewColumn(dialog, PREVIEW_WIDTH, window.innerWidth);
    setPreview({ index, left, width, rowTop: rect.top });
  };

  // The height of the preview is only known once it is drawn, and it changes when the images
  // have loaded: keep moving it up so that it never reaches below the window.
  useLayoutEffect(() => {
    const box = previewBox.current;
    if (!box || !preview) {
      return;
    }
    const { rowTop } = preview;
    const place = () => {
      box.style.top = `${previewTop(rowTop, box.offsetHeight, window.innerHeight)}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [preview]);

  const variants = state.status === 'done' ? state.variants : [];
  const shown = preview ? variants[preview.index] : undefined;
  const url = useMemo(
    () => (shown ? previewUrl(shown.doc, t(`optimize.preset.${shown.preset}`)) : undefined),
    [shown, t],
  );
  // The board the variants are compared with: the one that was searched.
  const current = state.status === 'done' ? searched.current : undefined;
  const currentMetrics = useMemo(() => (current ? layoutMetrics(current) : undefined), [current]);
  const currentUrl = useMemo(
    () => (current ? previewUrl(current, t('optimize.previewNow')) : undefined),
    [current, t],
  );
  const best = useMemo(() => bestOf(variants), [variants]);
  // Part of every saving in area comes from trimming alone; say how much, to be fair.
  const trimmedOnly = useMemo(() => {
    if (!current || searchedSize.current === 'keep') {
      return undefined;
    }
    const trimmed = cleanupLayout(current, { cuts: false, wires: false });
    return trimmed.trimmed ? trimmed.after : undefined;
  }, [current]);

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
      {variants.length > 0 && currentMetrics && (
        <p className="hint">
          {t('optimize.comparedWith', {
            size: `${currentMetrics.cols} × ${currentMetrics.rows}`,
            cuts: currentMetrics.cuts,
            wires: currentMetrics.wires,
          })}
          {trimmedOnly &&
            t('optimize.trimOnly', { size: `${trimmedOnly.cols} × ${trimmedOnly.rows}` })}
        </p>
      )}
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
                <span className="variant-head">
                  <strong>{t(`optimize.preset.${v.preset}`)}</strong>
                  {best[i]?.map((key) => (
                    <span key={key} className="variant-best">
                      {t(`optimize.best.${key}`)}
                    </span>
                  ))}
                </span>
                <span className="hint">{t(`optimize.presetGoal.${v.preset}`)}</span>
                {currentMetrics && <VariantExplanation variant={v} before={currentMetrics} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {preview && url && (
        <div
          ref={previewBox}
          className="variant-preview"
          style={{ left: preview.left, top: preview.rowTop, width: preview.width }}
        >
          {currentUrl && shown && (
            <figure>
              <figcaption>{t('optimize.previewNow')}</figcaption>
              <img src={currentUrl} alt={t('optimize.previewNowAlt')} />
            </figure>
          )}
          <figure>
            <figcaption>{shown && t(`optimize.preset.${shown.preset}`)}</figcaption>
            <img src={url} alt={t('optimize.previewAlt')} />
          </figure>
        </div>
      )}
    </fieldset>
  );
}

/** Why a variant is better than the current layout, and what it costs. */
function VariantExplanation({
  variant,
  before,
}: {
  variant: PlacementVariant;
  before: LayoutMetrics;
}) {
  const { t } = useTranslation();
  const after = variant.metrics;
  const comparison = compareLayouts(before, after);
  const steps = comparison.buildSteps;
  return (
    <>
      <LayoutChanges comparison={comparison} before={before} after={after} />
      {steps.after !== steps.before && (
        <span>{t('optimize.steps', { from: steps.before, to: steps.after })}</span>
      )}
      {comparison.worse.some((c) => c.aspect !== 'area') && (
        <span className="hint">{t('optimize.tradeOff.compact')}</span>
      )}
      {comparison.worse.some((c) => c.aspect === 'area') && (
        <span className="hint">{t('optimize.tradeOff.grow')}</span>
      )}
      <span className="hint">
        {t('optimize.variantVerified', { count: variant.moved })}
        {variant.rotated > 0 && t('optimize.variantRotated', { count: variant.rotated })}
        {variant.split > 0 && t('optimize.variantSplit', { count: variant.split })}
      </span>
    </>
  );
}
