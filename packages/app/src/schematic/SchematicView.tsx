import {
  type ComponentInstance,
  type Dir,
  type GridPos,
  labelRect,
  type NetLabel,
  netAt,
  type PlacedSymbol,
  type Point,
  resolvePins,
  type SchematicLayout,
  type SchematicShape,
  type SchematicWarning,
  textWidth,
} from '@board-sketch/core';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDerived, useSchematic } from '../store/derived';
import { documentStore, useDocument, useSelection } from '../store/documentStore';
import { LABEL_FROM_PINS, uiStore, useUiStore } from '../store/uiStore';
import { exportKicad, exportSchematicSvg, exportSpice, printSchematic } from './exports';
import { panSchematic, schematicViewBox, zoomSchematic } from './schematicCamera';

/** Rotation (degrees, clockwise) that turns a symbol drawn pointing down/up into `dir`. */
const DOWN_TO: Readonly<Record<Dir, number>> = { down: 0, left: 90, up: 180, right: 270 };
const UP_TO: Readonly<Record<Dir, number>> = { up: 0, right: 90, down: 180, left: 270 };
const STEP: Readonly<Record<Dir, Point>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

function Shape({ s }: { s: SchematicShape }) {
  switch (s.kind) {
    case 'line':
      return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />;
    case 'rect':
      return (
        <rect x={s.x} y={s.y} width={s.w} height={s.h} className={s.fill ? 'filled' : undefined} />
      );
    case 'circle':
      return <circle cx={s.cx} cy={s.cy} r={s.r} />;
    case 'poly': {
      const points = s.points.map((p) => `${p.x},${p.y}`).join(' ');
      return s.closed ? (
        <polygon points={points} className={s.fill ? 'filled' : undefined} />
      ) : (
        <polyline points={points} />
      );
    }
    case 'text':
      return (
        <text x={s.x} y={s.y} textAnchor={s.anchor} className={s.small ? 'small' : undefined}>
          {s.text}
        </text>
      );
  }
}

function SymbolView({
  symbol,
  selected,
  activeNet,
  onNet,
}: {
  symbol: PlacedSymbol;
  selected: boolean;
  activeNet: number | undefined;
  onNet: (netId: number | undefined) => void;
}) {
  const { box } = symbol;
  return (
    <g
      className={['sch-symbol', symbol.generic && 'generic', selected && 'selected']
        .filter(Boolean)
        .join(' ')}
      data-component={symbol.componentId}
    >
      <rect
        className="sch-hit"
        x={box.x - 0.3}
        y={box.y - 0.3}
        width={box.w + 0.6}
        height={box.h + 0.6}
      />
      {symbol.shapes.map((s) => (
        <Shape key={JSON.stringify(s)} s={s} />
      ))}
      {symbol.texts.map((t) => (
        <text key={t.role} x={t.x} y={t.y} textAnchor={t.anchor} className={`sch-${t.role}`}>
          {t.text}
        </text>
      ))}
      {symbol.pins.map((p) => (
        <circle
          key={p.id}
          className={['sch-pin', p.netId !== undefined && p.netId === activeNet && 'in-net']
            .filter(Boolean)
            .join(' ')}
          cx={p.at.x}
          cy={p.at.y}
          r={0.35}
          onPointerEnter={() => onNet(p.netId)}
          onPointerLeave={() => onNet(undefined)}
        />
      ))}
    </g>
  );
}

function PowerSymbol({ label }: { label: NetLabel }) {
  const { at, dir, name } = label;
  const step = STEP[dir];
  // Name beyond the symbol, kept upright.
  const tx = at.x + step.x * 2.6;
  const ty = at.y + step.y * 2.6;
  const anchor = step.x > 0 ? 'start' : step.x < 0 ? 'end' : 'middle';
  if (label.kind === 'gnd') {
    return (
      <>
        <g transform={`translate(${at.x} ${at.y}) rotate(${DOWN_TO[dir]})`}>
          <line x1={0} y1={0} x2={0} y2={1} />
          <line x1={-1} y1={1} x2={1} y2={1} />
          <line x1={-0.6} y1={1.4} x2={0.6} y2={1.4} />
          <line x1={-0.25} y1={1.8} x2={0.25} y2={1.8} />
        </g>
        {name !== 'GND' && (
          <text x={tx} y={ty} textAnchor={anchor} className="small">
            {name}
          </text>
        )}
      </>
    );
  }
  return (
    <>
      <g transform={`translate(${at.x} ${at.y}) rotate(${UP_TO[dir]})`}>
        <line x1={0} y1={0} x2={0} y2={-1.2} />
        <line x1={-0.8} y1={-1.2} x2={0.8} y2={-1.2} />
      </g>
      <text x={at.x + step.x * 1.9} y={at.y + step.y * 1.9} textAnchor={anchor} className="small">
        {name}
      </text>
    </>
  );
}

function LabelView({ label }: { label: NetLabel }) {
  if (label.kind !== 'label') {
    return <PowerSymbol label={label} />;
  }
  const { at, dir, name } = label;
  const step = STEP[dir];
  if (step.x !== 0) {
    const r = labelRect(label);
    return (
      <>
        <line x1={at.x} y1={at.y} x2={at.x + step.x * 0.4} y2={at.y} />
        <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={0.3} />
        <text x={r.x + r.w / 2} y={at.y} textAnchor="middle" className="small">
          {name}
        </text>
      </>
    );
  }
  // Vertical: keep the text horizontal, beyond the end of the stub.
  const w = textWidth(name, true) + 0.8;
  const cy = at.y + step.y * 1.1;
  return (
    <>
      <line x1={at.x} y1={at.y} x2={at.x} y2={at.y + step.y * 0.5} />
      <rect x={at.x - w / 2} y={cy - 0.6} width={w} height={1.2} rx={0.3} />
      <text x={at.x} y={cy} textAnchor="middle" className="small">
        {name}
      </text>
    </>
  );
}

/** Board hole of a pin of each net, used to share the highlighted net with the board view. */
function useNetHoles(layout: SchematicLayout, components: readonly ComponentInstance[]) {
  return useMemo(() => {
    const byId = new Map(components.map((c) => [c.id, c]));
    const holes = new Map<number, GridPos>();
    for (const net of layout.netlist.nets) {
      const node = net.nodes[0];
      const c = node && byId.get(node.componentId);
      const pin = c && resolvePins(c).find((p) => p.pinId === node.pinId);
      if (pin) {
        holes.set(net.id, pin.pos);
      }
    }
    return holes;
  }, [layout, components]);
}

function Warnings({
  warnings,
  layout,
}: {
  warnings: readonly SchematicWarning[];
  layout: SchematicLayout;
}) {
  const { t } = useTranslation();
  if (warnings.length === 0) {
    return null;
  }
  const designators = new Map(layout.netlist.components.map((c) => [c.id, c.designator]));
  const text = (w: SchematicWarning) =>
    t(`schematic.warning.${w.kind}`, {
      component: w.componentId ? (designators.get(w.componentId) ?? '?') : '',
      pin: w.pinId ?? '',
      net: w.net ?? '',
    });
  return (
    <details className="sch-warnings">
      <summary>{t('schematic.warnings', { count: warnings.length })}</summary>
      <ul>
        {warnings.map((w) => (
          <li key={`${w.kind}|${w.componentId ?? ''}|${w.pinId ?? ''}|${w.net ?? ''}`}>
            {w.componentId ? (
              <button
                type="button"
                className="link"
                onClick={() =>
                  documentStore
                    .getState()
                    .select({ components: [w.componentId as string], wires: [], cuts: [] })
                }
              >
                {text(w)}
              </button>
            ) : (
              text(w)
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function SchematicToolbar({ svg }: { svg: RefObject<SVGSVGElement | null> }) {
  const { t } = useTranslation();
  const layout = useSchematic();
  const labelFromPins = useUiStore((s) => s.labelFromPins);
  const ui = uiStore.getState();
  return (
    <div className="tools" role="toolbar" aria-label={t('schematic.title')}>
      <label title={t('schematic.labelsHint')}>
        {t('schematic.labels')}{' '}
        <select
          value={String(labelFromPins)}
          onChange={(e) => ui.setLabelFromPins(Number(e.target.value))}
        >
          {LABEL_FROM_PINS.map((n) => (
            <option key={n} value={String(n)}>
              {Number.isFinite(n) ? t('schematic.labelsFrom', { n }) : t('schematic.labelsNever')}
            </option>
          ))}
        </select>
      </label>
      <span className="divider" />
      <button
        type="button"
        title={t('schematic.svgHint')}
        onClick={() => exportSchematicSvg(svg.current, layout, t)}
      >
        {t('schematic.svg')}
      </button>
      <button type="button" title={t('schematic.kicadHint')} onClick={() => exportKicad(layout, t)}>
        {t('schematic.kicad')}
      </button>
      <button type="button" title={t('schematic.spiceHint')} onClick={() => exportSpice(layout, t)}>
        {t('schematic.spice')}
      </button>
      <button type="button" onClick={printSchematic}>
        {t('schematic.print')}
      </button>
      <span className="divider" />
      <button
        type="button"
        title={t('tool.zoomOut')}
        aria-label={t('tool.zoomOut')}
        onClick={() => zoomSchematic(layout.bounds, 0.8)}
      >
        −
      </button>
      <button
        type="button"
        title={t('tool.zoomFit')}
        aria-label={t('tool.zoomFit')}
        onClick={() => ui.setSchematicCamera(null)}
      >
        ⤢
      </button>
      <button
        type="button"
        title={t('tool.zoomIn')}
        aria-label={t('tool.zoomIn')}
        onClick={() => zoomSchematic(layout.bounds, 1.25)}
      >
        +
      </button>
    </div>
  );
}

/**
 * Schematic derived from the board. Read-only: hovering highlights a net here
 * and on the board, clicking a symbol selects the part.
 */
export function SchematicView() {
  const { t } = useTranslation();
  const doc = useDocument();
  const model = useDerived();
  const layout = useSchematic();
  const selection = useSelection();
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const camera = useUiStore((s) => s.schematicCamera);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; component?: string } | null>(null);
  const netHoles = useNetHoles(layout, doc.components);

  const pinnedNet = pinned ? netAt(model, pinned)?.id : undefined;
  const hoverNet = hover ? netAt(model, hover)?.id : undefined;
  const activeNet = pinnedNet ?? hoverNet;
  const selected = new Set(selection.components);
  const vb = schematicViewBox(layout.bounds, camera);

  const onNet = (netId: number | undefined) => {
    uiStore.getState().setHover(netId === undefined ? null : (netHoles.get(netId) ?? null));
  };

  // Wheel: Ctrl/⌘ zooms around the pointer, otherwise pans.
  const bounds = layout.bounds;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const ctm = svg.getScreenCTM();
      if (!ctm) {
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        zoomSchematic(boundsRef.current, Math.exp(-e.deltaY * 0.002), p.x, p.y);
      } else {
        panSchematic(boundsRef.current, -e.deltaX / ctm.a, -e.deltaY / ctm.a);
      }
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // Zoom keys (the app leaves them to the schematic while it is shown).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('dialog[open]') ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)))
      ) {
        return;
      }
      if (e.key === '+' || e.key === '=') {
        zoomSchematic(boundsRef.current, 1.25);
      } else if (e.key === '-') {
        zoomSchematic(boundsRef.current, 0.8);
      } else if (e.key === '0') {
        uiStore.getState().setSchematicCamera(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const componentAt = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest('[data-component]')?.getAttribute('data-component')
      : undefined;

  return (
    <div className="schematic">
      <SchematicToolbar svg={svgRef} />
      <svg
        ref={svgRef}
        className="schematic-svg"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        role="img"
        aria-label={t('schematic.title')}
        onPointerDown={(e) => {
          if (e.button === 0 || e.button === 1) {
            const component = componentAt(e.target) ?? undefined;
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              moved: false,
              ...(component ? { component } : {}),
            };
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const ctm = svgRef.current?.getScreenCTM();
          if (!d || !ctm) {
            return;
          }
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (d.moved || Math.abs(dx) + Math.abs(dy) > 4) {
            if (!d.moved) {
              // Capture only once panning starts, so clicks keep their targets.
              e.currentTarget.setPointerCapture(e.pointerId);
            }
            panSchematic(layout.bounds, dx / ctm.a, dy / ctm.a);
            drag.current = { ...d, x: e.clientX, y: e.clientY, moved: true };
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) {
            return;
          }
          const id = d.component;
          const store = documentStore.getState();
          if (id) {
            const already = store.selection.components.includes(id);
            const components = e.shiftKey
              ? already
                ? store.selection.components.filter((c) => c !== id)
                : [...store.selection.components, id]
              : [id];
            store.select({
              ...store.selection,
              components,
              ...(e.shiftKey ? {} : { wires: [], cuts: [] }),
            });
          } else if (hoverNet !== undefined && hover) {
            // Click on a wire or label pins its net (shared with the board).
            uiStore.getState().setPinned(hoverNet === pinnedNet ? null : hover);
          } else {
            store.select({ components: [], wires: [], cuts: [] });
            uiStore.getState().setPinned(null);
          }
        }}
        onPointerLeave={() => uiStore.getState().setHover(null)}
      >
        <title>{t('schematic.title')}</title>
        <g className="sch-wires">
          {layout.wires.map((w) => (
            <g
              key={`${w.from.x},${w.from.y},${w.to.x},${w.to.y}`}
              className={w.netId === activeNet ? 'in-net' : undefined}
              onPointerEnter={() => onNet(w.netId)}
              onPointerLeave={() => onNet(undefined)}
            >
              <line className="sch-wire-hit" x1={w.from.x} y1={w.from.y} x2={w.to.x} y2={w.to.y} />
              <line className="sch-wire" x1={w.from.x} y1={w.from.y} x2={w.to.x} y2={w.to.y} />
            </g>
          ))}
          {layout.junctions.map((j) => (
            <circle
              key={`${j.at.x},${j.at.y}`}
              className={['sch-junction', j.netId === activeNet && 'in-net']
                .filter(Boolean)
                .join(' ')}
              cx={j.at.x}
              cy={j.at.y}
              r={0.35}
            />
          ))}
        </g>
        {layout.symbols.map((s) => (
          <SymbolView
            key={s.componentId}
            symbol={s}
            selected={selected.has(s.componentId)}
            activeNet={activeNet}
            onNet={onNet}
          />
        ))}
        <g className="sch-labels">
          {layout.labels.map((l) => (
            <g
              key={`${l.at.x},${l.at.y}`}
              className={[`sch-label-${l.kind}`, l.netId === activeNet && 'in-net']
                .filter(Boolean)
                .join(' ')}
              onPointerEnter={() => onNet(l.netId)}
              onPointerLeave={() => onNet(undefined)}
            >
              <LabelView label={l} />
            </g>
          ))}
        </g>
        <g className="sch-nc">
          {layout.noConnects.map((n) => (
            <g key={`${n.componentId}.${n.pinId}`}>
              <line x1={n.at.x - 0.5} y1={n.at.y - 0.5} x2={n.at.x + 0.5} y2={n.at.y + 0.5} />
              <line x1={n.at.x - 0.5} y1={n.at.y + 0.5} x2={n.at.x + 0.5} y2={n.at.y - 0.5} />
            </g>
          ))}
        </g>
      </svg>
      {layout.symbols.length === 0 && <p className="sch-empty">{t('schematic.empty')}</p>}
      <Warnings warnings={layout.netlist.warnings} layout={layout} />
    </div>
  );
}
