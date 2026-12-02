import {
  type ComponentInstance,
  type CustomFootprint,
  FOOTPRINT_CATEGORIES,
  FOOTPRINT_FILE_EXTENSION,
  type FootprintCategory,
  footprintProblems,
  isFootprintUsed,
  newCustomFootprint,
  normalizeFootprint,
  type Point,
  parseFootprint,
  removeCustomFootprint,
  type ShapeStyle,
  saveCustomFootprint,
  serializeFootprint,
  togglePin,
} from '@board-sketch/core';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ComponentGraphic, range } from '../board/layers';
import { downloadText } from '../file/fileActions';
import { newId } from '../store/derived';
import { documentStore, useDocument } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { type DraftTool, draftBounds, shapeAt, shapeFromDrag } from './footprintDraft';
import { startPlacing } from './PartPicker';

const TOOLS: readonly DraftTool[] = ['pin', 'rect', 'circle', 'line', 'erase'];
const STYLES: readonly ShapeStyle[] = ['body', 'outline', 'mark'];
const EMPTY: ReadonlySet<string> = new Set();

/** File name for an exported footprint: its name in lower case, without odd characters. */
const exportName = (name: string) =>
  `${
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'footprint'
  }${FOOTPRINT_FILE_EXTENSION}`;

/**
 * Editor for custom footprints: pins on the hole grid, a body drawn from
 * rectangles, circles and lines, plus name, category and designator prefix.
 * Saving is one undo step and updates parts already placed.
 */
export function FootprintEditorDialog({ id }: { id: string | null }) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const doc = useDocument();
  const existing = id ? doc.footprints?.find((f) => f.id === id) : undefined;
  const [draft, setDraft] = useState<CustomFootprint>(
    () => existing ?? newCustomFootprint(newId(), t('footprintEditor.defaultName')),
  );
  const [tool, setTool] = useState<DraftTool>('pin');
  const [style, setStyle] = useState<ShapeStyle>('body');
  const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
  const [importFailed, setImportFailed] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const close = () => uiStore.getState().closeFootprintEditor();
  const problems = footprintProblems(draft);
  const used = existing !== undefined && isFootprintUsed(doc, existing.id);

  const toPoint = (e: PointerEvent<SVGSVGElement>): Point | null => {
    const matrix = svgRef.current?.getScreenCTM()?.inverse();
    if (!matrix) {
      return null;
    }
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix);
    return { x: p.x, y: p.y };
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const p = toPoint(e);
    if (!p) {
      return;
    }
    if (tool === 'pin') {
      setDraft((d) => togglePin(d, { col: Math.round(p.x) + 0, row: Math.round(p.y) + 0 }));
    } else if (tool === 'erase') {
      const i = shapeAt(draft.body, p);
      if (i >= 0) {
        setDraft((d) => ({ ...d, body: d.body.filter((_, j) => j !== i) }));
      }
    } else {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from: p, to: p });
    }
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const p = drag && toPoint(e);
    if (drag && p) {
      setDrag({ from: drag.from, to: p });
    }
  };
  const onPointerUp = () => {
    const shape = drag && shapeFromDrag(tool, drag.from, drag.to, style);
    if (shape) {
      setDraft((d) => ({ ...d, body: [...d.body, shape] }));
    }
    setDrag(null);
  };

  const save = () => {
    const fp = normalizeFootprint({ ...draft, name: draft.name.trim() });
    documentStore.getState().apply((d) => saveCustomFootprint(d, fp));
    close();
    if (!existing) {
      startPlacing(fp.id);
    }
  };
  const remove = () => {
    if (existing) {
      documentStore.getState().apply((d) => removeCustomFootprint(d, existing.id));
    }
    close();
  };
  const exportFile = () =>
    downloadText(
      exportName(draft.name),
      serializeFootprint(normalizeFootprint(draft)),
      'application/json',
    );
  const importFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    const imported = parseFootprint(await file.text());
    setImportFailed(imported === null);
    if (imported) {
      // Keep this footprint's id, so an import never replaces another footprint.
      setDraft({ ...imported, id: draft.id });
    }
  };

  const preview = drag && shapeFromDrag(tool, drag.from, drag.to, style);
  const shown: ComponentInstance = {
    id: 'draft',
    footprint: draft.id,
    params: {},
    pins: draft.pins,
    position: { col: 0, row: 0 },
    rotation: 0,
    designator: '',
  };
  const b = draftBounds(draft);
  const cols = range(b.w).map((i) => b.x + 0.5 + i);
  const rows = range(b.h).map((i) => b.y + 0.5 + i);
  const setPin = (index: number, patch: { id?: string; name?: string }) =>
    setDraft((d) => ({
      ...d,
      pins: d.pins.map((p, i) => {
        if (i !== index) {
          return p;
        }
        const next = { ...p, ...patch };
        if (next.name === '') {
          const { name: _empty, ...rest } = next;
          return rest;
        }
        return next;
      }),
    }));

  return (
    <dialog
      ref={dialogRef}
      className="footprint-editor"
      aria-labelledby="footprint-editor-title"
      onClose={close}
    >
      <h2 id="footprint-editor-title">
        {existing ? t('footprintEditor.titleEdit') : t('footprintEditor.titleNew')}
      </h2>
      <div className="field-row">
        <label className="field">
          <span>{t('footprintEditor.name')}</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className="field">
          <span>{t('footprintEditor.prefix')}</span>
          <input
            type="text"
            size={4}
            value={draft.designatorPrefix}
            onChange={(e) => setDraft({ ...draft, designatorPrefix: e.target.value.trim() })}
          />
        </label>
        <label className="field">
          <span>{t('footprintEditor.category')}</span>
          <select
            value={draft.category}
            onChange={(e) => setDraft({ ...draft, category: e.target.value as FootprintCategory })}
          >
            {FOOTPRINT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`footprint.category.${c}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="footprint-tools">
        <fieldset>
          <legend>{t('footprintEditor.tool.label')}</legend>
          {TOOLS.map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={tool === x}
              className={tool === x ? 'active' : undefined}
              onClick={() => setTool(x)}
            >
              {t(`footprintEditor.tool.${x}`)}
            </button>
          ))}
        </fieldset>
        {(tool === 'rect' || tool === 'circle') && (
          <label className="field">
            <span>{t('footprintEditor.style.label')}</span>
            <select value={style} onChange={(e) => setStyle(e.target.value as ShapeStyle)}>
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  {t(`footprintEditor.style.${s}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="hint">{t(`footprintEditor.toolHint.${tool}`)}</p>

      <svg
        ref={svgRef}
        className={`footprint-canvas tool-${tool}`}
        viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
        role="img"
        aria-label={t('footprintEditor.canvas')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        <rect className="substrate" x={b.x} y={b.y} width={b.w} height={b.h} />
        <g className="holes">
          {rows.flatMap((row) =>
            cols.map((col) => (
              <circle key={`${col},${row}`} className="hole" cx={col} cy={row} r={0.12} />
            )),
          )}
        </g>
        <g className="layer-components">
          <ComponentGraphic
            visual={{ component: shown, body: preview ? [...draft.body, preview] : draft.body }}
            selected={false}
            netPins={EMPTY}
            problem={false}
          />
        </g>
        <g className="footprint-pin-ids">
          {draft.pins.map((p) => (
            <text
              key={`${p.offset.col},${p.offset.row}`}
              x={p.offset.col + 0.3}
              y={p.offset.row - 0.3}
            >
              {p.id}
            </text>
          ))}
        </g>
      </svg>

      <table className="footprint-pins">
        <thead>
          <tr>
            <th>{t('footprintEditor.pinId')}</th>
            <th>{t('footprintEditor.pinName')}</th>
            <th>{t('footprintEditor.position')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {draft.pins.map((p, i) => (
            <tr key={`${p.offset.col},${p.offset.row}`}>
              <td>
                <input
                  type="text"
                  size={4}
                  aria-label={t('footprintEditor.pinId')}
                  value={p.id}
                  onChange={(e) => setPin(i, { id: e.target.value })}
                />
              </td>
              <td>
                <input
                  type="text"
                  size={8}
                  aria-label={t('footprintEditor.pinName')}
                  value={p.name ?? ''}
                  onChange={(e) => setPin(i, { name: e.target.value })}
                />
              </td>
              <td>
                {p.offset.col - (draft.pins[0]?.offset.col ?? 0)},{' '}
                {p.offset.row - (draft.pins[0]?.offset.row ?? 0)}
              </td>
              <td>
                <button
                  type="button"
                  onClick={() => setDraft((d) => togglePin(d, p.offset))}
                  aria-label={t('footprintEditor.removePin', { id: p.id })}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">{t('footprintEditor.pinHint')}</p>

      {problems.length > 0 && (
        <ul className="warning">
          {problems.map((p) => (
            <li key={p}>{t(`footprintEditor.problem.${p}`)}</li>
          ))}
        </ul>
      )}
      {importFailed && <p className="warning">{t('footprintEditor.importFailed')}</p>}
      {used && <p className="hint">{t('footprintEditor.usedHint')}</p>}

      <div className="actions">
        <button type="button" onClick={exportFile}>
          {t('footprintEditor.export')}
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          {t('footprintEditor.import')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void importFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {existing && (
          <button type="button" disabled={used} onClick={remove}>
            {t('footprintEditor.delete')}
          </button>
        )}
        <span className="spacer" />
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t('footprintEditor.cancel')}
        </button>
        <button type="button" disabled={problems.length > 0} onClick={save}>
          {t('footprintEditor.save')}
        </button>
      </div>
    </dialog>
  );
}
