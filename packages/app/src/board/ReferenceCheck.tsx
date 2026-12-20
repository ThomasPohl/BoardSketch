import {
  type BoardDocument,
  isCheckClean,
  type PinRef,
  parseKicadNetlist,
  type ReferenceCheck,
  referenceFromBoard,
  setReference,
} from '@board-sketch/core';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { fileStore } from '../file/fileStore';
import { derivedOf, useReferenceCheck } from '../store/derived';
import { documentStore, useDocument } from '../store/documentStore';

/** Reads a KiCad netlist file and stores it in the document (one undo step). */
async function importNetlist(file: File) {
  const { setNotice } = fileStore.getState();
  let text: string;
  try {
    text = await file.text();
  } catch {
    setNotice({ kind: 'netlist-error', name: file.name });
    return;
  }
  const result = parseKicadNetlist(text);
  if (!result.ok) {
    setNotice({ kind: 'netlist-error', name: file.name });
    return;
  }
  documentStore.getState().apply((d) => setReference(d, result.netlist));
  setNotice({ kind: 'netlist-imported', name: file.name });
}

/**
 * Keeps the current circuit as the reference (one undo step), to rework the
 * routing of a finished board and see whether it is still the same circuit.
 * Asks before replacing an existing reference.
 */
export function captureReference(confirmReplace: () => boolean) {
  const store = documentStore.getState();
  const doc = store.history.present;
  if (doc.reference && !confirmReplace()) {
    return;
  }
  const reference = referenceFromBoard(doc, derivedOf(doc), new Date().toISOString());
  store.apply((d) => setReference(d, reference));
}

/**
 * Import of a KiCad netlist (.net) to check the board against. Render `input`
 * outside of menus: the file input has to outlive the menu that opens it.
 */
export function useNetlistImport() {
  const inputRef = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={inputRef}
      type="file"
      accept=".net,text/plain"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) {
          void importNetlist(file);
        }
      }}
    />
  );
  return { input, open: () => inputRef.current?.click() };
}

const selectComponents = (ids: readonly string[]) =>
  documentStore.getState().select({ components: [...new Set(ids)], wires: [], cuts: [] });

interface Finding {
  readonly key: string;
  readonly text: string;
  readonly components: readonly string[];
}

/** One line per problem, in the order: parts, values, pins, shorts, opens. */
function findings(
  check: ReferenceCheck,
  doc: BoardDocument,
  t: ReturnType<typeof useTranslation>['t'],
): Finding[] {
  const designator = new Map(doc.components.map((c) => [c.id, c.designator]));
  const pinText = (p: PinRef) => `${designator.get(p.componentId) ?? '?'}.${p.pinId}`;
  const ids = (pins: readonly PinRef[]) => pins.map((p) => p.componentId);
  return [
    ...check.missing.map((d) => ({
      key: `missing|${d}`,
      text: t('reference.missing', { designator: d }),
      components: [],
    })),
    ...check.extra.map((id) => ({
      key: `extra|${id}`,
      text: t('reference.extra', { designator: designator.get(id) ?? '?' }),
      components: [id],
    })),
    ...check.valueMismatches.map((m) => ({
      key: `value|${m.componentId}`,
      text: t('reference.value', {
        designator: designator.get(m.componentId) ?? '?',
        expected: m.expected,
        actual: m.actual || '–',
      }),
      components: [m.componentId],
    })),
    ...check.unknownPins.map((u) => ({
      key: `pin|${u.componentId}|${u.pin}`,
      text: t('reference.unknownPin', {
        designator: designator.get(u.componentId) ?? '?',
        pin: u.pin,
      }),
      components: [u.componentId],
    })),
    ...check.shorts.map((s) => ({
      key: `short|${s.nets.join(',')}`,
      text: t('reference.short', { nets: s.nets.join(', '), pins: s.pins.map(pinText).join(', ') }),
      components: ids(s.pins),
    })),
    ...check.opens.map((o) => ({
      key: `open|${o.net}`,
      text: t('reference.open', {
        net: o.net,
        groups: o.groups.map((g) => g.map(pinText).join(', ')).join(' | '),
      }),
      components: ids(o.groups.flat()),
    })),
  ];
}

/** Result of the check against the reference; a click selects the parts involved. */
export function ReferenceCheckPanel() {
  const { t, i18n } = useTranslation();
  const doc = useDocument();
  const check = useReferenceCheck();
  if (!check || !doc.reference) {
    return null;
  }
  const list = findings(check, doc, t);
  const clean = isCheckClean(check);
  const { capturedAt } = doc.reference;
  // A captured reference is the board's own circuit: while reworking it, differences
  // are expected along the way, so they are shown neutrally and the panel stays closed.
  const date = capturedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(capturedAt),
      )
    : '';
  const source = doc.reference.source ?? t('reference.netlist');
  const summary = capturedAt
    ? clean
      ? t('reference.capturedClean', { date })
      : t('reference.capturedProblems', { count: list.length, date })
    : clean
      ? t('reference.clean', { source })
      : t('reference.problems', { count: list.length, source });
  const tone = clean ? 'ok' : capturedAt ? 'changed' : 'problem';
  return (
    <details className="reference-check" {...(capturedAt ? {} : { open: !clean })}>
      <summary className={tone} data-testid="reference-summary">
        {summary}
      </summary>
      <ul>
        {list.map((f) => (
          <li key={f.key}>
            {f.components.length > 0 ? (
              <button type="button" className="link" onClick={() => selectComponents(f.components)}>
                {f.text}
              </button>
            ) : (
              f.text
            )}
          </li>
        ))}
      </ul>
      {check.airwires.length > 0 && <p className="hint">{t('reference.airwires')}</p>}
      <button
        type="button"
        onClick={() => documentStore.getState().apply((d) => setReference(d, undefined))}
      >
        {t(capturedAt ? 'reference.removeCaptured' : 'reference.remove')}
      </button>
    </details>
  );
}
