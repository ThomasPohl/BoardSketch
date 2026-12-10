import {
  type BandColor,
  BOARD_TYPE_SIZES,
  BOARD_TYPES,
  type Board,
  type BoardType,
  type ComponentInstance,
  colorCode,
  copyItems,
  cutStripsUnderIcs,
  GRID_PITCH_MM,
  type GridPos,
  isCustomFootprint,
  isSelectionEmpty,
  libraryOf,
  NO_PART,
  needsIcCuts,
  netAt,
  type ParamDef,
  parseResistance,
  partsFor,
  refreshComponentPins,
  removeItems,
  resistorAxial,
  resistorGeometry,
  resolvePart,
  rotateItems,
  type Side,
  type StripDirection,
  setBoard,
  setComponentParams,
  setComponentPart,
  setComponentsFixed,
  setWireSide,
  updateComponentLabels,
} from '@board-sketch/core';
import { type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatOhms, mm, optionLabel } from '../i18n/format';
import { footprintName, paramName } from '../i18n/names';
import { newId, useDerived, useNetlist } from '../store/derived';
import { documentStore, useDocument, useSelection } from '../store/documentStore';
import { uiStore, useUiStore } from '../store/uiStore';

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
  // Types made for one size (busboard) bring it along, in the same undo step
  const changeType = (type: BoardType) => update({ type, ...BOARD_TYPE_SIZES[type] });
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
        <span>{t('board.type.label')}</span>
        <select value={board.type} onChange={(e) => changeType(e.target.value as BoardType)}>
          {BOARD_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`board.type.${type}`)}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{t(`board.typeHint.${board.type}`)}</p>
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

/**
 * Pinout for the schematic, for parts whose pins do not say what they do
 * (transistors, regulators, ICs). Never changes the board.
 */
function PartSelect({ component }: { component: ComponentInstance }) {
  const { t } = useTranslation();
  const { apply } = documentStore.getState();
  const choices = partsFor(component);
  if (choices.length === 0) {
    return null;
  }
  const resolved = resolvePart(component);
  const { part: _chosen, ...withoutPart } = component;
  const recognised = resolvePart(withoutPart).part;
  const value =
    component.part === NO_PART || choices.some((p) => p.id === component.part)
      ? component.part
      : '';
  return (
    <>
      <label className="field">
        <span>{t('inspector.part.label')}</span>
        <select
          value={value}
          onChange={(e) => apply((d) => setComponentPart(d, component.id, e.target.value))}
        >
          <option value="">
            {t('inspector.part.auto', { name: recognised?.name ?? t('inspector.part.generic') })}
          </option>
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value={NO_PART}>{t('inspector.part.generic')}</option>
        </select>
      </label>
      {!resolved.part && component.part !== NO_PART && (
        <p className="hint">{t('inspector.part.genericHint')}</p>
      )}
      {resolved.mismatch && <p className="warning">{t('inspector.part.mismatch')}</p>}
    </>
  );
}

const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

const selectComponent = (id: string) =>
  documentStore.getState().select({ components: [id], wires: [], cuts: [] });

/** The pinned net: name, member pins (clickable) and how much copper and wire it uses. */
function NetSection({ hole }: { hole: GridPos }) {
  const { t } = useTranslation();
  const doc = useDocument();
  const model = useDerived();
  const netlist = useNetlist();
  const net = netAt(model, hole);
  if (!net) {
    return null;
  }
  const name = netlist.nets.find((n) => n.id === net.id)?.name;
  const components = new Map(netlist.components.map((c) => [c.id, c]));
  const pins = net.pins
    .map((p) => {
      const c = components.get(p.componentId);
      return {
        ...p,
        label: `${c?.designator ?? '?'}.${p.pinId}`,
        name: c?.pins.find((x) => x.id === p.pinId)?.name,
      };
    })
    .sort((a, b) => compareText(a.label, b.label));
  const wires = new Set(net.wires);
  const inNet = doc.wires.filter((w) => wires.has(w.id));
  const top = inNet.filter((w) => w.side === 'top').length;
  const blobs = inNet.filter((w) => w.blob).length;
  const bottom = inNet.length - top - blobs;

  return (
    <section className="net-info">
      <h2>{t('inspector.net.title', { name: name ?? t('inspector.net.unnamed') })}</h2>
      {pins.length === 0 ? (
        <p className="hint">{t('inspector.net.noPins')}</p>
      ) : (
        <ul className="net-pins">
          {pins.map((p) => (
            <li key={p.label}>
              <button type="button" className="link" onClick={() => selectComponent(p.componentId)}>
                {p.label}
              </button>
              {p.name && <span className="pin-name"> {p.name}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">
        {[
          t('inspector.net.holes', { count: net.holes.length }),
          t('inspector.net.wiresTop', { count: top }),
          t('inspector.net.wiresBottom', { count: bottom }),
          ...(blobs > 0 ? [t('inspector.net.blobs', { count: blobs })] : []),
        ].join(' · ')}
      </p>
    </section>
  );
}

/** Net of every pin of a component. */
function PinNets({ component }: { component: ComponentInstance }) {
  const { t } = useTranslation();
  const netlist = useNetlist();
  const netOfPin = new Map<string, string>();
  for (const net of netlist.nets) {
    for (const node of net.nodes) {
      if (node.componentId === component.id) {
        netOfPin.set(node.pinId, net.name);
      }
    }
  }
  const names = netlist.components.find((c) => c.id === component.id)?.pins;
  return (
    <details className="pin-nets">
      <summary>{t('inspector.net.pins')}</summary>
      <table>
        <tbody>
          {component.pins.map((pin) => {
            const pinName = names?.find((p) => p.id === pin.id)?.name;
            return (
              <tr key={pin.id}>
                <th scope="row">
                  {pin.id}
                  {pinName && <span className="pin-name"> {pinName}</span>}
                </th>
                <td>{netOfPin.get(pin.id) ?? t('inspector.net.unconnected')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

function ComponentSection({ component }: { component: ComponentInstance }) {
  const { t } = useTranslation();
  const model = useDerived();
  const { apply } = documentStore.getState();
  const doc = useDocument();
  const library = libraryOf(doc);
  const def = library.get(component.footprint);
  const outdated = model.outdatedComponents.includes(component.id);

  return (
    <section>
      <h2>
        {component.designator} · {footprintName(t, component.footprint, library)}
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
      {def === resistorAxial && <ResistorInfo component={component} />}
      {def?.params.map((p) => (
        <label className="field" key={p.key}>
          <span>{paramName(t, p.key)}</span>
          <select
            value={String(component.params[p.key] ?? p.default)}
            onChange={(e) => {
              const raw = e.target.value;
              const value = p.options?.find((o) => String(o) === raw) ?? raw;
              apply((d) => setComponentParams(d, component.id, { [p.key]: value }, libraryOf(d)));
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
      <label title={t('inspector.fixedHint')}>
        <input
          type="checkbox"
          checked={component.fixed === true}
          onChange={(e) => apply((d) => setComponentsFixed(d, [component.id], e.target.checked))}
        />{' '}
        {t('inspector.fixed')}
      </label>
      <PartSelect component={component} />
      <PinNets component={component} />
      {needsIcCuts(doc, component) && (
        <p className="warning">
          {t('check.ic-rows-shorted-short')}{' '}
          <button
            type="button"
            onClick={() => apply((d) => cutStripsUnderIcs(d, [component.id], newId))}
          >
            {t('check.cutUnderIc')}
          </button>
        </p>
      )}
      {def && isCustomFootprint(def.id) && (
        <button
          type="button"
          onClick={() => uiStore.getState().openFootprintEditor(component.footprint)}
        >
          {t('footprintEditor.edit')}
        </button>
      )}
      {!def && <p className="warning">{t('inspector.unknownFootprint')}</p>}
      {outdated && (
        <p className="warning">
          {t('inspector.outdated')}{' '}
          <button
            type="button"
            onClick={() => apply((d) => refreshComponentPins(d, [component.id], libraryOf(d)))}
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
  const pinned = useUiStore((s) => s.pinned);
  const { apply } = documentStore.getState();

  if (isSelectionEmpty(selection)) {
    return (
      <aside className="panel inspector" aria-label={t('inspector.title')}>
        {pinned && <NetSection hole={pinned} />}
        <BoardSection board={doc.board} />
      </aside>
    );
  }

  const single =
    selection.components.length === 1 && selection.wires.length === 0 && selection.cuts.length === 0
      ? doc.components.find((c) => c.id === selection.components[0])
      : undefined;
  // Solder blobs are always on the copper side: no side to choose.
  const wires = doc.wires.filter((w) => selection.wires.includes(w.id) && !w.blob);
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
          onClick={() => uiStore.getState().startPasting(copyItems(doc, selection))}
        >
          {t('inspector.duplicate')}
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
