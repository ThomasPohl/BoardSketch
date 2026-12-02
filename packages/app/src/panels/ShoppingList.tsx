import {
  type Bom,
  type BomCsvRow,
  type BomLine,
  buildBom,
  DIP_SOCKET,
  type FootprintLibrary,
  libraryOf,
  takesIcSocket,
  toCsv,
} from '@board-sketch/core';
import type { TFunction } from 'i18next';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { displayName, downloadText } from '../file/fileActions';
import { useFileStore } from '../file/fileStore';
import { optionLabel } from '../i18n/format';
import { footprintName, paramName } from '../i18n/names';
import { useDocument } from '../store/documentStore';

/** One row of the list, parts and materials alike. */
interface Row {
  readonly key: string;
  readonly quantity: string;
  readonly part: string;
  readonly value: string;
  readonly details: string;
  readonly designators: string;
}

const partName = (t: TFunction, line: BomLine, library: FootprintLibrary) =>
  line.footprint === DIP_SOCKET ? t('bom.socket') : footprintName(t, line.footprint, library);

function details(t: TFunction, line: BomLine, library: FootprintLibrary): string {
  const defs = library.get(line.footprint)?.params ?? [];
  return line.params
    .map((p) => {
      const def = defs.find((d) => d.key === p.key) ?? { key: p.key };
      return `${paramName(t, p.key)}: ${optionLabel(def, p.value)}`;
    })
    .join(' · ');
}

/** Rounds a wire length up to whole centimetres. */
const cm = (lengthMm: number) => Math.ceil(lengthMm / 10);

/** Parts first, then board and wire. */
function rowsOf(t: TFunction, bom: Bom, language: string, library: FootprintLibrary): Row[] {
  const parts = bom.lines.map(
    (line): Row => ({
      key: `${line.footprint}|${line.value}|${details(t, line, library)}|${line.designators[0] ?? ''}`,
      quantity: String(line.quantity),
      part: partName(t, line, library),
      value: line.value,
      details: details(t, line, library),
      designators: line.designators.join(', '),
    }),
  );
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  const materials: Row[] = [
    {
      key: 'board',
      quantity: '1',
      part: t(`board.type.${bom.board.type}`),
      value: '',
      details: t('bom.boardSize', {
        cols: bom.board.cols,
        rows: bom.board.rows,
        width: size.format(Math.ceil(bom.board.widthMm)),
        height: size.format(Math.ceil(bom.board.heightMm)),
      }),
      designators: '',
    },
  ];
  if (bom.topWires.count > 0) {
    materials.push({
      key: 'wire-top',
      quantity: t('bom.cm', { count: cm(bom.topWires.lengthMm) }),
      part: t('bom.wireTop'),
      value: '',
      details: t('bom.wires', { count: bom.topWires.count }),
      designators: '',
    });
  }
  if (bom.bottomWires.count > 0) {
    materials.push({
      key: 'wire-bottom',
      quantity: t('bom.cm', { count: cm(bom.bottomWires.lengthMm) }),
      part: t('bom.wireBottom'),
      value: '',
      details: t('bom.wires', { count: bom.bottomWires.count }),
      designators: '',
    });
  }
  return [...parts, ...materials];
}

/** Plain-text list with check boxes, for notes apps and messages. */
function asText(title: string, rows: readonly Row[]): string {
  const lines = rows.map((r) => {
    const what = [r.part, r.value].filter(Boolean).join(' ');
    const extra = [r.details, r.designators && `(${r.designators})`].filter(Boolean).join(' ');
    return `☐ ${r.quantity}× ${what}${extra ? ` – ${extra}` : ''}`;
  });
  return `${title}\n\n${lines.join('\n')}\n`;
}

/** Bill of materials as a shopping list: tick off, copy, download as CSV, print. */
export function ShoppingList({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const doc = useDocument();
  const fileName = useFileStore((s) => s.fileName);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [icSockets, setIcSockets] = useState(true);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const library = libraryOf(doc);
  const bom = buildBom(doc, library, { icSockets });
  const rows = rowsOf(t, bom, i18n.language, library);
  const hasDip = doc.components.some((c) => takesIcSocket(library.get(c.footprint)));
  const name = fileName ? displayName(fileName) : t('file.defaultName');
  const title = `${t('bom.title')} – ${name}`;
  const partCount = bom.lines.reduce((n, l) => n + l.quantity, 0);

  const toggle = (key: string) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });

  const downloadCsv = () => {
    const header = [
      t('bom.quantity'),
      t('bom.part'),
      t('inspector.value'),
      t('bom.details'),
      t('bom.designators'),
    ];
    const csvRows: BomCsvRow[] = rows.map((r) => ({
      quantity: Number(r.quantity) || 0,
      part: r.part,
      value: r.value,
      // Wire is measured in cm, not counted: keep the length in the details.
      details: /^\d+$/.test(r.quantity) ? r.details : `${r.quantity}, ${r.details}`,
      designators: r.designators,
    }));
    // Comma-decimal locales open CSV with ";" in spreadsheets; the BOM keeps Ω and µ intact.
    const separator = (1.5).toLocaleString(i18n.language).includes(',') ? ';' : ',';
    downloadText(
      `${name}-${t('bom.fileSuffix')}.csv`,
      `﻿${toCsv(header, csvRows, separator)}`,
      'text/csv;charset=utf-8',
    );
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText(title, rows));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (e.g. insecure context): the CSV download still works.
    }
  };

  return (
    <dialog ref={dialogRef} className="shopping-list" aria-labelledby="bom-title" onClose={onClose}>
      <header>
        <h2 id="bom-title">{title}</h2>
        <button type="button" className="close" aria-label={t('bom.close')} onClick={onClose}>
          ×
        </button>
      </header>

      {bom.lines.length === 0 ? (
        <p className="hint">{t('bom.empty')}</p>
      ) : (
        <p className="hint">
          {t('bom.summary', { parts: partCount, lines: bom.lines.length })} {t('bom.tickHint')}
        </p>
      )}
      {bom.missingValues.length > 0 && (
        <p className="warning">
          {t('bom.missingValues', { designators: bom.missingValues.join(', ') })}
        </p>
      )}
      {hasDip && (
        <label className="check">
          <input
            type="checkbox"
            checked={icSockets}
            onChange={(e) => setIcSockets(e.target.checked)}
          />{' '}
          {t('bom.icSockets')}
        </label>
      )}

      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">{t('bom.done')}</span>
            </th>
            <th scope="col">{t('bom.quantity')}</th>
            <th scope="col">{t('bom.part')}</th>
            <th scope="col">{t('inspector.value')}</th>
            <th scope="col">{t('bom.details')}</th>
            <th scope="col">{t('bom.designators')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={done.has(r.key) ? 'done' : undefined}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${t('bom.done')}: ${r.part} ${r.value}`}
                  checked={done.has(r.key)}
                  onChange={() => toggle(r.key)}
                />
              </td>
              <td className="qty">{r.quantity}</td>
              <td>{r.part}</td>
              <td className="value">{r.value}</td>
              <td className="details">{r.details}</td>
              <td className="refs">{r.designators}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="actions">
        <button type="button" onClick={() => void copy()}>
          {copied ? t('bom.copied') : t('bom.copy')}
        </button>
        <button type="button" onClick={downloadCsv}>
          {t('bom.csv')}
        </button>
        <button type="button" onClick={() => window.print()}>
          {t('bom.print')}
        </button>
        <span className="spacer" />
        <button type="button" onClick={onClose}>
          {t('bom.close')}
        </button>
      </footer>
    </dialog>
  );
}
