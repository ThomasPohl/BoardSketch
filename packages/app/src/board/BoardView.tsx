import {
  type BodyShape,
  builtinLibrary,
  type ComponentInstance,
  type GridPos,
  isOnBoard,
  type Net,
  netAt,
} from '@board-sketch/core';
import { type PointerEvent, useMemo, useRef } from 'react';
import { useDerived } from '../store/derived';
import { useDocument, useSelection } from '../store/documentStore';
import { useUiStore } from '../store/uiStore';
import {
  ComponentGraphic,
  ComponentLabel,
  type ComponentVisual,
  ConflictLayer,
  CutLayer,
  LabelLayer,
  MARGIN,
  NetLayer,
  StaticLayer,
  WireLayer,
} from './layers';

const EMPTY: ReadonlySet<string> = new Set();

/** Body graphics per component instance; instances are immutable, so this cache stays valid. */
const visualCache = new WeakMap<ComponentInstance, ComponentVisual>();

function visualOf(component: ComponentInstance): ComponentVisual {
  let visual = visualCache.get(component);
  if (!visual) {
    const def = builtinLibrary.get(component.footprint);
    visual = { component, body: def ? def.build(component.params).body : fallbackBody(component) };
    visualCache.set(component, visual);
  }
  return visual;
}

/** Outline around the pins for components whose footprint is unknown. */
function fallbackBody(component: ComponentInstance): BodyShape[] {
  const cols = component.pins.map((p) => p.offset.col);
  const rows = component.pins.map((p) => p.offset.row);
  if (cols.length === 0) {
    return [];
  }
  const x = Math.min(...cols) - 0.5;
  const y = Math.min(...rows) - 0.5;
  return [
    {
      kind: 'rect',
      x,
      y,
      w: Math.max(...cols) - x + 0.5,
      h: Math.max(...rows) - y + 0.5,
      style: 'outline',
    },
  ];
}

interface Props {
  /** Accessible title of the drawing. */
  title: string;
}

/**
 * The board in layers: static (substrate, strips, holes) → cuts → net
 * highlight → bottom wires → components → top wires → conflicts → overlay.
 * In the copper-side view everything except text is mirrored left–right.
 */
export function BoardView({ title }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const doc = useDocument();
  const selection = useSelection();
  const model = useDerived();
  const view = useUiStore((s) => s.view);
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const setHover = useUiStore((s) => s.setHover);
  const setPinned = useUiStore((s) => s.setPinned);

  const { board } = doc;
  const mirrored = view === 'bottom';

  const pinnedNet = pinned ? netAt(model, pinned) : undefined;
  const hoverNet = hover ? netAt(model, hover) : undefined;
  const secondaryNet = hoverNet && hoverNet.id !== pinnedNet?.id ? hoverNet : undefined;
  const activeNet: Net | undefined = pinnedNet ?? hoverNet;

  const netPinsByComponent = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const p of activeNet?.pins ?? []) {
      const set = map.get(p.componentId) ?? new Set<string>();
      set.add(p.pinId);
      map.set(p.componentId, set);
    }
    return map;
  }, [activeNet]);
  const netWires = useMemo(() => new Set(activeNet?.wires ?? []), [activeNet]);
  const selected = useMemo(() => new Set(selection.components), [selection]);
  const problems = useMemo(
    () => new Set([...model.outdatedComponents, ...model.unknownFootprints]),
    [model],
  );

  const holeFromEvent = (e: PointerEvent<SVGSVGElement>): GridPos | null => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) {
      return null;
    }
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const col = Math.round(p.x);
    const pos = { col: mirrored ? board.cols - 1 - col : col, row: Math.round(p.y) };
    return isOnBoard(board, pos) ? pos : null;
  };

  const handleClick = (e: PointerEvent<SVGSVGElement>) => {
    const hole = holeFromEvent(e);
    const net = hole ? netAt(model, hole) : undefined;
    // Clicking the pinned net again (or outside the board) releases it.
    setPinned(hole && net && net.id !== pinnedNet?.id ? hole : null);
  };

  const viewBox = [-MARGIN, -MARGIN, board.cols - 1 + 2 * MARGIN, board.rows - 1 + 2 * MARGIN];
  const mirror = mirrored ? `translate(${board.cols - 1} 0) scale(-1 1)` : undefined;

  return (
    <svg
      ref={svgRef}
      className={`board view-${view}`}
      viewBox={viewBox.join(' ')}
      role="img"
      onPointerMove={(e) => setHover(holeFromEvent(e))}
      onPointerLeave={() => setHover(null)}
      onPointerUp={handleClick}
    >
      <title>{title}</title>
      <g transform={mirror}>
        <StaticLayer board={board} />
        <CutLayer board={board} cuts={doc.cuts} />
        {secondaryNet && (
          <NetLayer board={board} net={secondaryNet} cuts={doc.cuts} className="net-secondary" />
        )}
        {activeNet && (
          <NetLayer board={board} net={activeNet} cuts={doc.cuts} className="net-active" />
        )}
        <WireLayer wires={doc.wires} side="bottom" highlighted={netWires} />
        <g className="layer-components">
          {doc.components.map((c) => (
            <ComponentGraphic
              key={c.id}
              visual={visualOf(c)}
              selected={selected.has(c.id)}
              netPins={netPinsByComponent.get(c.id) ?? EMPTY}
              problem={problems.has(c.id)}
            />
          ))}
        </g>
        <WireLayer wires={doc.wires} side="top" highlighted={netWires} />
        <ConflictLayer conflicts={model.conflicts} />
        <g className="layer-overlay">
          {hover && <circle className="hole-hover" cx={hover.col} cy={hover.row} r={0.34} />}
          {pinned && <circle className="hole-pinned" cx={pinned.col} cy={pinned.row} r={0.4} />}
        </g>
      </g>
      <LabelLayer board={board} mirrored={mirrored} />
      <g className="layer-component-labels">
        {doc.components.map((c) => (
          <ComponentLabel key={c.id} component={c} board={board} mirrored={mirrored} />
        ))}
      </g>
    </svg>
  );
}
