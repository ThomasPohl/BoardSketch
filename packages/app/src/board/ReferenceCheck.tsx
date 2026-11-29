import {
  type BoardDocument,
  isCheckClean,
  type PinRef,
  parseKicadNetlist,
  type ReferenceCheck,
  setReference,
} from '@board-sketch/core';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { fileStore } from '../file/fileStore';
import { useReferenceCheck } from '../store/derived';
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

/** Tool bar button that imports a KiCad netlist (.net) to check the board against. */
export function ImportNetlistButton() {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        title={t('reference.importHint')}
        onClick={() => inputRef.current?.click()}
      >
        {t('reference.import')}
      </button>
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
    </>
  );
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

/** Result of the check against the imported netlist; a click selects the parts involved. */
export function ReferenceCheckPanel() {
  const { t } = useTranslation();
  const doc = useDocument();
  const check = useReferenceCheck();
  if (!check || !doc.reference) {
    return null;
  }
  const list = findings(check, doc, t);
  const source = doc.reference.source ?? t('reference.netlist');
  return (
    <details className="reference-check" open={!isCheckClean(check)}>
      <summary className={isCheckClean(check) ? 'ok' : 'problem'}>
        {isCheckClean(check)
          ? t('reference.clean', { source })
          : t('reference.problems', { count: list.length, source })}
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
        {t('reference.remove')}
      </button>
    </details>
  );
}
