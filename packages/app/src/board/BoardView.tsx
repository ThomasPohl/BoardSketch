import {
  addComponent,
  addPos,
  addWire,
  builtinLibrary,
  type ComponentInstance,
  createComponent,
  cutStripsUnderIcs,
  cutTarget,
  defaultParams,
  type GridPos,
  type HitItem,
  hitTest,
  holeKey,
  isOnBoard,
  isSelected,
  itemsInRect,
  mergeSelections,
  moveItems,
  type Net,
  netAt,
  type Point,
  pasteItems,
  resolvePins,
  samePos,
  selectionOf,
  snap,
  toggleCut,
  toggleInSelection,
} from '@board-sketch/core';
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { newId, useDerived, useReferenceCheck } from '../store/derived';
import { documentStore, useDocument, useSelection } from '../store/documentStore';
import { uiStore, useUiStore } from '../store/uiStore';
import { panBy, viewBoxFor, zoomAt } from './camera';
import { LineControls, LineRemoveDialog, type PendingRemoval } from './LineControls';
import {
  ComponentGraphic,
  ComponentLabel,
  ConflictLayer,
  CutLayer,
  LabelLayer,
  NetLayer,
  StaticLayer,
  WireLayer,
} from './layers';
import { visualOf } from './visuals';

const EMPTY: ReadonlySet<string> = new Set();

type Drag =
  | { kind: 'pan'; lastX: number; lastY: number }
  | { kind: 'move'; start: GridPos; moved: boolean }
  | { kind: 'band'; start: Point; additive: boolean }
  | { kind: 'wire' };

interface Props {
  /** Accessible title of the drawing. */
  title: string;
}

/**
 * The board with all tools.
 *
 * Layers: static (substrate, strips, holes) → cuts → net highlight → bottom
 * wires → components → top wires → conflicts → tool previews and overlay.
 * In the copper-side view everything except text is mirrored left–right.
 */
export function BoardView({ title }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const spaceDown = useRef(false);
  const [band, setBand] = useState<{ a: Point; b: Point } | null>(null);
  const [wireStart, setWireStart] = useState<GridPos | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [removal, setRemoval] = useState<PendingRemoval | null>(null);

  const doc = useDocument();
  const selection = useSelection();
  const model = useDerived();
  const referenceCheck = useReferenceCheck();
  const view = useUiStore((s) => s.view);
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const tool = useUiStore((s) => s.tool);
  const placeFootprint = useUiStore((s) => s.placeFootprint);
  const placeRotation = useUiStore((s) => s.placeRotation);
  const pasteFragment = useUiStore((s) => s.pasteFragment);
  const wireSide = useUiStore((s) => s.wireSide);
  const camera = useUiStore((s) => s.camera);
  const assembly = useUiStore((s) => s.assembly);

  const { board } = doc;
  const mirrored = view === 'bottom';

  // --- Net highlight -------------------------------------------------------
  const pinnedNet = pinned ? netAt(model, pinned) : undefined;
  const hoverNet = tool === 'select' && hover ? netAt(model, hover) : undefined;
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
  const selectedComponents = useMemo(() => new Set(selection.components), [selection]);
  const selectedWires = useMemo(() => new Set(selection.wires), [selection]);
  const selectedCuts = useMemo(() => new Set(selection.cuts), [selection]);
  const problems = useMemo(
    () => new Set([...model.outdatedComponents, ...model.unknownFootprints]),
    [model],
  );

  // --- Tool previews -------------------------------------------------------
  const ghost = useMemo((): ComponentInstance | null => {
    const def = placeFootprint ? builtinLibrary.get(placeFootprint) : undefined;
    if (tool !== 'place' || !def || !hover) {
      return null;
    }
    const params = defaultParams(def);
    return {
      id: 'ghost',
      footprint: def.id,
      params,
      pins: def.build(params).pins,
      position: hover,
      rotation: placeRotation,
      designator: '',
    };
  }, [tool, placeFootprint, placeRotation, hover]);

  /** Pins of the placement preview that would end up off the board, on a used or drilled hole. */
  const ghostBadPins = useMemo(() => {
    if (!ghost) {
      return [];
    }
    const drilled = new Set(doc.cuts.filter((c) => c.kind === 'hole').map((c) => holeKey(c.at)));
    return resolvePins(ghost)
      .map((p) => p.pos)
      .filter(
        (p) => !isOnBoard(board, p) || model.occupancy.has(holeKey(p)) || drilled.has(holeKey(p)),
      );
  }, [ghost, doc.cuts, board, model]);

  /** The paste tool's items, moved to the pointer. */
  const pastePreview = useMemo(() => {
    if (tool !== 'paste' || !pasteFragment || !hover) {
      return null;
    }
    return {
      components: pasteFragment.components.map((c) => ({
        ...c,
        position: addPos(c.position, hover),
      })),
      wires: pasteFragment.wires.map((w) => ({
        ...w,
        from: addPos(w.from, hover),
        to: addPos(w.to, hover),
      })),
      cuts: pasteFragment.cuts.map((k) => ({ ...k, at: addPos(k.at, hover) })),
    };
  }, [tool, pasteFragment, hover]);

  const cutPreview = tool === 'cut' && pointer ? cutTarget(board, pointer) : null;

  // --- Coordinates ---------------------------------------------------------
  /** Pointer position in grid units (un-mirrored). */
  const pointOf = (clientX: number, clientY: number): Point | null => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) {
      return null;
    }
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: mirrored ? board.cols - 1 - p.x : p.x, y: p.y };
  };
  const holeOf = (p: Point | null): GridPos | null => {
    if (!p) {
      return null;
    }
    const h = snap(p);
    return isOnBoard(board, h) ? h : null;
  };

  // --- Wheel: pan; Ctrl/⌘ + wheel or trackpad pinch: zoom -------------------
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
      const ui = uiStore.getState();
      const { board: b } = documentStore.getState().history.present;
      if (e.ctrlKey || e.metaKey) {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        ui.setCamera(zoomAt(b, ui.camera, Math.exp(-e.deltaY * 0.002), p.x, p.y));
      } else {
        ui.setCamera(panBy(b, ui.camera, -e.deltaX / ctm.a, -e.deltaY / ctm.a));
      }
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // --- Keys handled by the board itself ------------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        spaceDown.current = true;
      }
      if (e.key === 'Escape') {
        setWireStart(null);
        setBand(null);
        if (drag.current?.kind === 'move') {
          documentStore.getState().cancelGesture();
        }
        drag.current = null;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        spaceDown.current = false;
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Leaving the wire tool drops a half-drawn wire.
  useEffect(() => {
    if (tool !== 'wire') {
      setWireStart(null);
    }
  }, [tool]);

  // --- Pointer handling ----------------------------------------------------
  const store = documentStore.getState;

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = pointOf(e.clientX, e.clientY);
    if (!p) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);

    if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
      drag.current = { kind: 'pan', lastX: e.clientX, lastY: e.clientY };
      return;
    }
    if (e.button !== 0) {
      return;
    }

    const current = store().history.present;
    switch (tool) {
      case 'select': {
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        const hit: HitItem | null = hitTest(current, p);
        if (!hit) {
          drag.current = { kind: 'band', start: p, additive };
          setBand({ a: p, b: p });
          return;
        }
        const sel = store().selection;
        if (additive) {
          store().select(toggleInSelection(sel, hit));
        } else if (!isSelected(sel, hit)) {
          store().select(selectionOf(hit));
        }
        if (isSelected(store().selection, hit)) {
          store().beginGesture();
          drag.current = { kind: 'move', start: snap(p), moved: false };
        }
        return;
      }
      case 'place': {
        const def = placeFootprint ? builtinLibrary.get(placeFootprint) : undefined;
        if (def) {
          const position = snap(p);
          const autoCut = uiStore.getState().autoCutIc;
          // Placement and the cuts under an IC form one undo step.
          store().apply((d) => {
            const component = createComponent(d, def, {
              id: newId(),
              position,
              rotation: placeRotation,
            });
            const placed = addComponent(d, component);
            return autoCut ? cutStripsUnderIcs(placed, [component.id], newId) : placed;
          });
        }
        return;
      }
      case 'paste': {
        const fragment = uiStore.getState().pasteFragment;
        if (fragment) {
          const offset = snap(p);
          let pasted = store().selection;
          store().apply((d) => {
            const result = pasteItems(d, fragment, offset, newId);
            pasted = result.selection;
            return result.doc;
          });
          store().select(pasted);
          uiStore.getState().setTool('select');
        }
        return;
      }
      case 'cut': {
        const target = cutTarget(current.board, p);
        if (target) {
          store().apply((d) => toggleCut(d, { id: newId(), ...target }));
        }
        return;
      }
      case 'wire': {
        const hole = holeOf(p);
        if (!hole) {
          return;
        }
        if (!wireStart) {
          setWireStart(hole);
        }
        drag.current = { kind: 'wire' };
        return;
      }
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = pointOf(e.clientX, e.clientY);
    setPointer(p);
    uiStore.getState().setHover(holeOf(p));
    const d = drag.current;
    if (!d || !p) {
      return;
    }
    switch (d.kind) {
      case 'pan': {
        const ctm = svgRef.current?.getScreenCTM();
        if (ctm) {
          const ui = uiStore.getState();
          const dx = (e.clientX - d.lastX) / ctm.a;
          const dy = (e.clientY - d.lastY) / ctm.a;
          ui.setCamera(panBy(board, ui.camera, dx, dy));
        }
        drag.current = { ...d, lastX: e.clientX, lastY: e.clientY };
        return;
      }
      case 'move': {
        const now = snap(p);
        const delta = { col: now.col - d.start.col, row: now.row - d.start.row };
        if (d.moved || delta.col !== 0 || delta.row !== 0) {
          const sel = store().selection;
          store().updateGesture((doc0) => moveItems(doc0, sel, delta));
          drag.current = { ...d, moved: true };
        }
        return;
      }
      case 'band':
        setBand({ a: d.start, b: p });
        return;
      case 'wire':
        return;
    }
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    const p = pointOf(e.clientX, e.clientY);
    if (!d || !p) {
      return;
    }
    switch (d.kind) {
      case 'move':
        store().endGesture();
        return;
      case 'band': {
        setBand(null);
        const small = Math.abs(p.x - d.start.x) < 0.25 && Math.abs(p.y - d.start.y) < 0.25;
        if (small) {
          // Click on an empty spot: clear the selection and pin / release the net there.
          if (!d.additive) {
            store().select({ components: [], wires: [], cuts: [] });
          }
          const hole = holeOf(p);
          const net = hole ? netAt(model, hole) : undefined;
          uiStore.getState().setPinned(hole && net && net.id !== pinnedNet?.id ? hole : null);
          return;
        }
        const r = {
          minX: Math.min(d.start.x, p.x),
          minY: Math.min(d.start.y, p.y),
          maxX: Math.max(d.start.x, p.x),
          maxY: Math.max(d.start.y, p.y),
        };
        const inside = itemsInRect(store().history.present, r);
        store().select(d.additive ? mergeSelections(store().selection, inside) : inside);
        return;
      }
      case 'wire': {
        const hole = holeOf(p);
        if (wireStart && hole && !samePos(hole, wireStart)) {
          const from = wireStart;
          store().apply((doc0) => addWire(doc0, { id: newId(), from, to: hole, side: wireSide }));
          setWireStart(null);
        }
        // Released on the start hole: keep it and finish with a second click.
        return;
      }
      case 'pan':
        return;
    }
  };

  // --- Rendering -----------------------------------------------------------
  const vb = viewBoxFor(board, camera);
  const mirror = mirrored ? `translate(${board.cols - 1} 0) scale(-1 1)` : undefined;
  const bandRect = band && {
    x: Math.min(band.a.x, band.b.x),
    y: Math.min(band.a.y, band.b.y),
    w: Math.abs(band.a.x - band.b.x),
    h: Math.abs(band.a.y - band.b.y),
  };

  return (
    <>
      <svg
        ref={svgRef}
        className={`board view-${view} tool-${tool}${assembly ? ' assembly-mode' : ''}`}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        role="img"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          uiStore.getState().setHover(null);
          setPointer(null);
        }}
      >
        <title>{title}</title>
        <g transform={mirror}>
          <StaticLayer board={board} />
          <CutLayer board={board} cuts={doc.cuts} selected={selectedCuts} />
          {secondaryNet && (
            <NetLayer board={board} net={secondaryNet} cuts={doc.cuts} className="net-secondary" />
          )}
          {activeNet && (
            <NetLayer board={board} net={activeNet} cuts={doc.cuts} className="net-active" />
          )}
          <WireLayer
            wires={doc.wires}
            side="bottom"
            highlighted={netWires}
            selected={selectedWires}
          />
          <g className="layer-components">
            {doc.components.map((c) => (
              <ComponentGraphic
                key={c.id}
                visual={visualOf(c)}
                selected={selectedComponents.has(c.id)}
                netPins={netPinsByComponent.get(c.id) ?? EMPTY}
                problem={problems.has(c.id)}
              />
            ))}
          </g>
          <WireLayer wires={doc.wires} side="top" highlighted={netWires} selected={selectedWires} />
          <ConflictLayer conflicts={model.conflicts} />
          {referenceCheck && referenceCheck.airwires.length > 0 && (
            <g className="layer-airwires">
              {referenceCheck.airwires.map((a) => (
                <line
                  key={`${a.net}|${a.from.col},${a.from.row}|${a.to.col},${a.to.row}`}
                  className="airwire"
                  x1={a.from.col}
                  y1={a.from.row}
                  x2={a.to.col}
                  y2={a.to.row}
                />
              ))}
            </g>
          )}
          <g className="layer-overlay">
            {cutPreview && (
              <CutLayer
                board={board}
                cuts={[{ id: 'preview', ...cutPreview }]}
                className="cut-preview"
              />
            )}
            {ghost && (
              <g className="ghost">
                <ComponentGraphic
                  visual={visualOf(ghost)}
                  selected={false}
                  netPins={EMPTY}
                  problem={false}
                />
                {ghostBadPins.map((h) => (
                  <circle key={holeKey(h)} className="ghost-bad" cx={h.col} cy={h.row} r={0.35} />
                ))}
              </g>
            )}
            {pastePreview && (
              <g className="ghost">
                <CutLayer board={board} cuts={pastePreview.cuts} className="cut-preview" />
                <WireLayer wires={pastePreview.wires} side="bottom" highlighted={EMPTY} />
                {pastePreview.components.map((c) => (
                  <ComponentGraphic
                    key={c.id}
                    visual={visualOf(c)}
                    selected={false}
                    netPins={EMPTY}
                    problem={false}
                  />
                ))}
                <WireLayer wires={pastePreview.wires} side="top" highlighted={EMPTY} />
              </g>
            )}
            {tool === 'wire' && wireStart && hover && (
              <line
                className={`wire-preview wire-preview-${wireSide}`}
                x1={wireStart.col}
                y1={wireStart.row}
                x2={hover.col}
                y2={hover.row}
              />
            )}
            {tool !== 'place' && tool !== 'paste' && hover && (
              <circle className="hole-hover" cx={hover.col} cy={hover.row} r={0.34} />
            )}
            {pinned && <circle className="hole-pinned" cx={pinned.col} cy={pinned.row} r={0.4} />}
            {bandRect && (
              <rect
                className="band"
                x={bandRect.x}
                y={bandRect.y}
                width={bandRect.w}
                height={bandRect.h}
              />
            )}
          </g>
        </g>
        <LabelLayer board={board} mirrored={mirrored} />
        <g className="layer-component-labels">
          {doc.components.map((c) => (
            <ComponentLabel key={c.id} component={c} board={board} mirrored={mirrored} />
          ))}
        </g>
        <LineControls board={board} mirrored={mirrored} onAsk={setRemoval} />
      </svg>
      {removal && <LineRemoveDialog pending={removal} doc={doc} onClose={() => setRemoval(null)} />}
    </>
  );
}
