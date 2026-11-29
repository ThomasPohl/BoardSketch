import { type CleanupOptions, cleanupLayout, GRID_PITCH_MM } from '@board-sketch/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fitView } from '../commands/zoom';
import { newId } from '../store/derived';
import { documentStore, useDocument } from '../store/documentStore';
import { PlacementSearch } from './PlacementSearch';

/** Removes waste from the layout and shrinks the board; the circuit stays the same. */
export function OptimizeDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doc = useDocument();
  const [cuts, setCuts] = useState(true);
  const [wires, setWires] = useState(true);
  const [trim, setTrim] = useState(true);
  const [reroute, setReroute] = useState(false);
  const options: CleanupOptions = useMemo(
    () => ({ cuts, wires, trim, reroute, newId }),
    [cuts, wires, trim, reroute],
  );
  const result = useMemo(() => cleanupLayout(doc, options), [doc, options]);
  const changed = result.doc !== doc;
  const { before, after } = result;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const apply = () => {
    documentStore.getState().apply((d) => cleanupLayout(d, options).doc);
    if (result.trimmed) {
      fitView();
    }
    dialogRef.current?.close();
  };

  const cm = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const length = (steps: number) =>
    t('optimize.cm', { cm: cm.format((steps * GRID_PITCH_MM) / 10) });
  const rows = [
    {
      label: t('optimize.board'),
      from: `${before.cols} × ${before.rows}`,
      to: `${after.cols} × ${after.rows}`,
    },
    { label: t('optimize.cutsRow'), from: before.cuts, to: after.cuts },
    { label: t('optimize.wiresRow'), from: before.wires, to: after.wires },
    {
      label: t('optimize.wireLengthRow'),
      from: length(before.wireLength),
      to: length(after.wireLength),
    },
  ];

  // Why each change is safe and worth it, in the words of the user.
  const unusedCuts = result.removedCuts - result.duplicateCuts;
  const reasons = [
    unusedCuts > 0 && t('optimize.reason.unusedCuts', { count: unusedCuts }),
    result.duplicateCuts > 0 && t('optimize.reason.duplicateCuts', { count: result.duplicateCuts }),
    result.removedWires > 0 && t('optimize.reason.wires', { count: result.removedWires }),
    result.rerouted && t('optimize.reason.rerouted'),
    result.trimmed &&
      t('optimize.reason.trimmed', {
        count: before.holes - after.holes,
        from: `${before.cols} × ${before.rows}`,
        to: `${after.cols} × ${after.rows}`,
      }),
  ].filter((r): r is string => typeof r === 'string');

  return (
    <dialog
      ref={dialogRef}
      className="export-image optimize-layout"
      aria-labelledby="optimize-title"
      onClose={onClose}
    >
      <h2 id="optimize-title">{t('optimize.title')}</h2>
      <p>{t('optimize.intro')}</p>
      <label>
        <input type="checkbox" checked={cuts} onChange={(e) => setCuts(e.target.checked)} />{' '}
        {t('optimize.cuts')}
      </label>
      <label>
        <input type="checkbox" checked={wires} onChange={(e) => setWires(e.target.checked)} />{' '}
        {t('optimize.wires')}
      </label>
      <label>
        <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} />{' '}
        {t('optimize.trim')}
      </label>
      <label title={t('optimize.rerouteHint')}>
        <input type="checkbox" checked={reroute} onChange={(e) => setReroute(e.target.checked)} />{' '}
        {t('optimize.reroute')}
      </label>
      {changed ? (
        <>
          <table className="optimize-result">
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  <td>
                    {r.from} → <strong>{r.to}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="optimize-reasons">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="optimize-verified">{t('optimize.verified')}</p>
        </>
      ) : (
        <p>{t('optimize.nothing')}</p>
      )}
      <PlacementSearch onApplied={() => dialogRef.current?.close()} />
      <div className="actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t('optimize.cancel')}
        </button>
        <button type="button" disabled={!changed} onClick={apply}>
          {t('optimize.apply')}
        </button>
      </div>
    </dialog>
  );
}
