import {
  type BandColor,
  type Board,
  builtinLibrary,
  type ComponentInstance,
  colorCode,
  GRID_PITCH_MM,
  isSelectionEmpty,
  type ParamDef,
  type ParamValue,
  parseResistance,
  refreshComponentPins,
  resistorAxial,
  resistorGeometry,
  removeItems,
  rotateItems,
  type Side,
  type StripDirection,
  setBoard,
  setComponentParams,
  setWireSide,
  updateComponentLabels,
} from '@board-sketch/core';
import { type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { footprintName, paramName } from '../i18n/names';
import { useDerived } from '../store/derived';
import { documentStore, useDocument, useSelection } from '../store/documentStore';

export const MIN_BOARD = 2;
export const MAX_BOARD = 200;

const clampSize = (n: number) =>
  Number.isFinite(n) ? Math.min(MAX_BOARD, Math.max(MIN_BOARD, Math.round(n))) : MIN_BOARD;

/** Text field that commits on Enter or when it loses focus; Esc restores the value. */
function CommitInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // Follow outside changes (undo, other selection) while not editing.
  if (value !== shown) {
    setShown(value);
    setDraft(value);
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setDraft(value);
      e.stopPropagation();
    }
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== value) {
            onCommit(draft);
          }
        }}
        onKeyDown={onKeyDown}
      />
    </label>
  );
}

/** Size field: like `CommitInput`, for whole numbers. */
function NumberInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  return (
    <CommitInput
      label={label}
      value={String(value)}
      onCommit={(v) => {
        const n = clampSize(Number(v));
        if (n !== value) {
          onCommit(n);
        }
      }}
    />
  );
}

/** Power ratings as printed in catalogues. */
const WATT_FRACTIONS: Readonly<Record<string, string>> = {
  '0.125': '1/8',
  '0.25': '1/4',
  '0.5': '1/2',
};

const mm = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');

function optionLabel(def: ParamDef, value: ParamValue): string {
  if (def.unit === 'grid' && typeof value === 'number') {
    return `${value} (${mm(value * GRID_PITCH_MM)} mm)`;
  }
  if (def.unit === 'W') {
    return `${WATT_FRACTIONS[String(value)] ?? value} W`;
  }
  return def.unit === 'mm' ? `${value} mm` : String(value);
}

const SI_PREFIXES = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
] as const;

/** Resistance with SI prefix in the UI language, e.g. "4,7 kΩ". */
function formatOhms(ohms: number, language: string): string {
  const [factor, prefix] = SI_PREFIXES.find(([f]) => ohms >= f) ?? [1, ''];
  const n = new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(ohms / factor);
  return `${n} ${prefix}Ω`;
}

/** Colour band swatch with its name as tooltip. */
function Band({ color, name }: { color: BandColor; name: string }) {
  return (
    <svg className="band-swatch" viewBox="0 0 1 1" role="img" aria-label={name}>
      <title>{name}</title>
      <rect className={`color-${color}`} width="1" height="1" />
    </svg>
  );
}

/** Decoded value, colour code and mounting hints of an axial resistor. */
function ResistorInfo({ component }: { component: ComponentInstance }) {
  const { t, i18n } = useTranslation();
  const geometry = resistorGeometry(component.params);
  const bands = Number(component.params.bands) === 5 ? 5 : 4;
  const ohms = component.value ? parseResistance(component.value) : null;
  const code = ohms === null ? null : colorCode(ohms, bands);
  const colors = code ? [...code.value, ...(code.value.length > 1 ? [code.tolerance] : [])] : [];
  const names = colors.map((c) => t(`resistor.color.${c}`));
  return (
    <div className="resistor-info">
      {ohms === null ? (
        <p className="hint">{t('resistor.unknownValue')}</p>
      ) : code ? (
        <p className="resistor-code">
          <span>{ohms === 0 ? t('resistor.zero') : formatOhms(ohms, i18n.language)}</span>
          <span className="bands" title={`${t('resistor.code')}: ${names.join(' – ')}`}>
            {colors.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: bands repeat colours, the position is the identity
              <Band key={i} color={c} name={names[i] ?? c} />
            ))}
          </span>
          <span className="band-names">{names.join(' – ')}</span>
        </p>
      ) : (
        <p className="warning">
          {t('resistor.notExact', { value: formatOhms(ohms, i18n.language), bands })}
        </p>
      )}
      {geometry.mount === 'standing' && <p className="hint">{t('resistor.standing')}</p>}
      {!geometry.fits &&
        (geometry.mount === 'lying' ? (
          <p className="warning">
            {t('resistor.tooLong', {
              length: mm(geometry.length * GRID_PITCH_MM),
              min: geometry.minLyingPitch,
            })}
          </p>
        ) : (
          <p className="warning">
            {t('resistor.tooThick', { diameter: mm(geometry.diameter * GRID_PITCH_MM) })}
          </p>
        ))}
    </div>
  );
}

function BoardSection({ board }: { board: Board }) {
  const { t } = useTranslation();
  const { apply } = documentStore.getState();
  const update = (patch: Partial<Board>) => apply((d) => setBoard(d, { ...d.board, ...patch }));
  return (
    <section>
      <h2>{t('inspector.board')}</h2>
      <div className="field-row">
        <NumberInput
          label={t('inspector.cols')}
          value={board.cols}
          onCommit={(cols) => update({ cols })}
        />
        <NumberInput
          label={t('inspector.rows')}
          value={board.rows}
          onCommit={(rows) => update({ rows })}
        />
      </div>
      <label className="field">
        <span>{t('board.stripDirection.label')}</span>
        <select
          value={board.stripDirection}
          onChange={(e) => update({ stripDirection: e.target.value as StripDirection })}
        >
          <option value="horizontal">{t('board.stripDirection.horizontal')}</option>
          <option value="vertical">{t('board.stripDirection.vertical')}</option>
        </select>
      </label>
      <p className="hint">{t('inspector.hint')}</p>
    </section>
  );
}

function ComponentSection({ component }: { component: ComponentInstance }) {
  const { t } = useTranslation();
  const model = useDerived();
  const { apply } = documentStore.getState();
  const def = builtinLibrary.get(component.footprint);
  const outdated = model.outdatedComponents.includes(component.id);

  return (
    <section>
      <h2>
        {component.designator} · {footprintName(t, component.footprint)}
      </h2>
      <CommitInput
        label={t('inspector.designator')}
        value={component.designator}
        onCommit={(designator) =>
          apply((d) => updateComponentLabels(d, component.id, { designator }))
        }
      />
      <CommitInput
        label={t('inspector.value')}
        value={component.value ?? ''}
        onCommit={(value) => apply((d) => updateComponentLabels(d, component.id, { value }))}
      />
      {def?.params.map((p) => (
        <label className="field" key={p.key}>
          <span>{paramName(t, p.key)}</span>
          <select
            value={String(component.params[p.key] ?? p.default)}
            onChange={(e) => {
              const raw = e.target.value;
              const value = p.options?.find((o) => String(o) === raw) ?? raw;
              apply((d) => setComponentParams(d, component.id, { [p.key]: value }, builtinLibrary));
            }}
          >
            {(p.options ?? paramRange(p)).map((o) => (
              <option key={String(o)} value={String(o)}>
                {optionLabel(p, o)}
              </option>
            ))}
          </select>
        </label>
      ))}
      {def === resistorAxial && <ResistorInfo component={component} />}
      {!def && <p className="warning">{t('inspector.unknownFootprint')}</p>}
      {outdated && (
        <p className="warning">
          {t('inspector.outdated')}{' '}
          <button
            type="button"
            onClick={() => apply((d) => refreshComponentPins(d, [component.id], builtinLibrary))}
          >
            {t('inspector.refresh')}
          </button>
        </p>
      )}
    </section>
  );
}

/** Values of an `int` parameter without explicit options. */
function paramRange(p: ParamDef): number[] {
  const min = p.min ?? 1;
  const max = p.max ?? min + 20;
  const step = p.step ?? 1;
  const values: number[] = [];
  for (let v = min; v <= max; v += step) {
    values.push(v);
  }
  return values;
}

/** Properties of the selection, or of the board when nothing is selected. */
export function Inspector() {
  const { t } = useTranslation();
  const doc = useDocument();
  const selection = useSelection();
  const { apply } = documentStore.getState();

  if (isSelectionEmpty(selection)) {
    return (
      <aside className="panel inspector" aria-label={t('inspector.title')}>
        <BoardSection board={doc.board} />
      </aside>
    );
  }

  const single =
    selection.components.length === 1 && selection.wires.length === 0 && selection.cuts.length === 0
      ? doc.components.find((c) => c.id === selection.components[0])
      : undefined;
  const wires = doc.wires.filter((w) => selection.wires.includes(w.id));
  const wireSide: Side | 'mixed' | null =
    wires.length === 0
      ? null
      : wires.every((w) => w.side === wires[0]?.side)
        ? (wires[0]?.side ?? null)
        : 'mixed';
  const count = selection.components.length + selection.wires.length + selection.cuts.length;

  return (
    <aside className="panel inspector" aria-label={t('inspector.title')}>
      {single ? (
        <ComponentSection key={single.id} component={single} />
      ) : (
        <section>
          <h2>{t('inspector.selected', { count })}</h2>
        </section>
      )}
      {wireSide && (
        <section>
          <label className="field">
            <span>{t('inspector.wireSide')}</span>
            <select
              value={wireSide}
              onChange={(e) => {
                const side = e.target.value;
                if (side === 'top' || side === 'bottom') {
                  apply((d) => setWireSide(d, selection.wires, side));
                }
              }}
            >
              {wireSide === 'mixed' && <option value="mixed">{t('inspector.mixed')}</option>}
              <option value="top">{t('wire.top')}</option>
              <option value="bottom">{t('wire.bottom')}</option>
            </select>
          </label>
        </section>
      )}
      <div className="actions">
        <button type="button" onClick={() => apply((d) => rotateItems(d, selection))}>
          {t('inspector.rotate')}
        </button>
        <button
          type="button"
          className="danger"
          onClick={() => apply((d) => removeItems(d, selection))}
        >
          {t('inspector.delete')}
        </button>
      </div>
    </aside>
  );
}
