import type { PlacementVariant } from '@board-sketch/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fitView } from '../commands/zoom';
import { documentStore, useDocument, useDocumentStore } from '../store/documentStore';
import { type PlacementRun, runPlacementSearch } from './placementSearch';

const EFFORTS = { quick: 400, normal: 1000, thorough: 2500 } as const;
type Effort = keyof typeof EFFORTS;

type State =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly share: number }
  | { readonly status: 'failed' }
  | { readonly status: 'done'; readonly variants: readonly PlacementVariant[] };

/** Placement search in the optimize dialog: parts are moved, the circuit stays the same. */
export function PlacementSearch({ onApplied }: { onApplied: () => void }) {
  const { t } = useTranslation();
  const doc = useDocument();
  const selected = useDocumentStore((s) => s.selection.components);
  const [effort, setEffort] = useState<Effort>('normal');
  const [keepSelected, setKeepSelected] = useState(true);
  const [state, setState] = useState<State>({ status: 'idle' });
  const run = useRef<PlacementRun | null>(null);
  /** The document the variants belong to. */
  const searched = useRef(doc);

  // A search that is still running when the dialog closes is of no use.
  useEffect(() => () => run.current?.cancel(), []);

  const start = () => {
    searched.current = doc;
    setState({ status: 'running', share: 0 });
    const locked = keepSelected ? selected : [];
    const search = runPlacementSearch(doc, locked, EFFORTS[effort], (share) =>
      setState({ status: 'running', share }),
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

  const running = state.status === 'running';
  return (
    <fieldset className="placement-search">
      <legend>{t('optimize.placement')}</legend>
      <p>{t('optimize.placementIntro')}</p>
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
      <label title={selected.length === 0 ? t('optimize.keepSelectedHint') : undefined}>
        <input
          type="checkbox"
          checked={keepSelected && selected.length > 0}
          disabled={running || selected.length === 0}
          onChange={(e) => setKeepSelected(e.target.checked)}
        />{' '}
        {t('optimize.keepSelected')}
      </label>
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
      {state.status === 'done' && state.variants.length === 0 && <p>{t('optimize.noVariant')}</p>}
      {state.status === 'done' && state.variants.length > 0 && (
        <ul className="placement-variants">
          {state.variants.map((v) => (
            <li key={v.preset}>
              <div>
                <strong>{t(`optimize.preset.${v.preset}`)}</strong>
                <br />
                {t('optimize.variantSummary', {
                  cols: v.metrics.cols,
                  rows: v.metrics.rows,
                  cuts: v.metrics.cuts,
                  wires: v.metrics.wires,
                  moved: v.moved,
                })}
              </div>
              <button type="button" onClick={() => apply(v)}>
                {t('optimize.useVariant')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
