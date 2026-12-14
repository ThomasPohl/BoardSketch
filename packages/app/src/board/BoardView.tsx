import { holeKey, libraryOf, type Net, netAt, type Point } from '@board-sketch/core';
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { derivedOf, newId, useDerived, useReferenceCheck } from '../store/derived';
import { documentStore, useDocument, useSelection } from '../store/documentStore';
import { uiStore, useUiStore } from '../store/uiStore';
import { panBy, viewBoxFor, zoomAt } from './camera';
import { LineControls, LineRemoveDialog, type PendingRemoval } from './LineControls';
import {
  BlobShape,
  ComponentGraphic,
  ComponentLabel,
  ConflictLayer,
  CutLayer,
  LabelLayer,
  NetLayer,
  StaticLayer,
  WireLayer,
} from './layers';
import { BoardGestures, type BoardPointer, EMPTY_OVERLAY, holeAt, TOOLS } from './tools';
import { visualOf } from './visuals';

const EMPTY: ReadonlySet<string> = new Set();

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
 *
 * What each tool does on press, drag and release lives in `./tools`; this component converts
 * pointer events to grid coordinates, handles panning and draws the result.
 */
export function BoardView({ title }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pan = useRef<{ lastX: number; lastY: number } | null>(null);
  const spaceDown = useRef(false);
  const [overlay, setOverlay] = useState(EMPTY_OVERLAY);
  const overlayRef = useRef(EMPTY_OVERLAY);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [removal, setRemoval] = useState<PendingRemoval | null>(null);

  const gestures = useMemo(
    () =>
      new BoardGestures({
        documents: documentStore,
        ui: uiStore,
        newId,
        derived: derivedOf,
        getOverlay: () => overlayRef.current,
        setOverlay: (next) => {
          overlayRef.current = next;
          setOverlay(next);
        },
      }),
    [],
  );

  const doc = useDocument();
  const selection = useSelection();
  const model = useDerived();
  const referenceCheck = useReferenceCheck();
  const view = useUiStore((s) => s.view);
  const hover = useUiStore((s) => s.hover);
  const pinned = useUiStore((s) => s.pinned);
  const tool = useUiStore((s) => s.tool);
  const focus = useUiStore((s) => s.focus);
  const placeFootprint = useUiStore((s) => s.placeFootprint);
  const placeRotation = useUiStore((s) => s.placeRotation);
  const pasteFragment = useUiStore((s) => s.pasteFragment);
  const camera = useUiStore((s) => s.camera);
  const assembly = useUiStore((s) => s.assembly);

  const { board } = doc;
  const library = libraryOf(doc);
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

  // --- Tool preview --------------------------------------------------------
  const preview = useMemo(
    () =>
      TOOLS[tool].preview({
        doc,
        model,
        ui: { placeFootprint, placeRotation, pasteFragment, view, hover },
        pointer,
        overlay,
      }),
    [tool, doc, model, placeFootprint, placeRotation, pasteFragment, view, hover, pointer, overlay],
  );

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
  const boardPointer = (e: ReactPointerEvent<SVGSVGElement>): BoardPointer | null => {
    const point = pointOf(e.clientX, e.clientY);
    return point && { point, additive: e.shiftKey || e.ctrlKey || e.metaKey };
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
        pan.current = null;
        gestures.cancel();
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
  }, [gestures]);

  // Leaving a tool drops what it started, e.g. a half-drawn wire.
  const previousTool = useRef(tool);
  useEffect(() => {
    if (previousTool.current !== tool) {
      gestures.toolChanged(previousTool.current);
      previousTool.current = tool;
    }
  }, [tool, gestures]);

  // --- Pointer handling ----------------------------------------------------
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = boardPointer(e);
    if (!p) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
      pan.current = { lastX: e.clientX, lastY: e.clientY };
      return;
    }
    if (e.button === 0) {
      gestures.down(p);
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = boardPointer(e);
    setPointer(p?.point ?? null);
    uiStore.getState().setHover(p ? holeAt(board, p.point) : null);
    if (!p) {
      return;
    }
    if (pan.current) {
      const ctm = svgRef.current?.getScreenCTM();
      if (ctm) {
        const ui = uiStore.getState();
        const dx = (e.clientX - pan.current.lastX) / ctm.a;
        const dy = (e.clientY - pan.current.lastY) / ctm.a;
        ui.setCamera(panBy(board, ui.camera, dx, dy));
      }
      pan.current = { lastX: e.clientX, lastY: e.clientY };
      return;
    }
    gestures.move(p);
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pan.current) {
      pan.current = null;
      return;
    }
    const p = boardPointer(e);
    if (p) {
      gestures.up(p);
    }
  };

  // --- Rendering -----------------------------------------------------------
  const vb = viewBoxFor(board, camera);
  const mirror = mirrored ? `translate(${board.cols - 1} 0) scale(-1 1)` : undefined;
  const { band } = overlay;
  const bandRect = band && {
    x: Math.min(band.a.x, band.b.x),
    y: Math.min(band.a.y, band.b.y),
    w: Math.abs(band.a.x - band.b.x),
    h: Math.abs(band.a.y - band.b.y),
  };
  const { ghost } = preview;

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
          <StaticLayer board={board} side={view} />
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
                visual={visualOf(c, library)}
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
            {focus && (
              <rect
                key={focus.seq}
                className="focus-mark"
                x={focus.rect.minX - 0.25}
                y={focus.rect.minY - 0.25}
                width={focus.rect.maxX - focus.rect.minX + 0.5}
                height={focus.rect.maxY - focus.rect.minY + 0.5}
                rx={0.4}
              />
            )}
            {preview.cut && <CutLayer board={board} cuts={[preview.cut]} className="cut-preview" />}
            {ghost && (
              <g className="ghost">
                {ghost.cuts.length > 0 && (
                  <CutLayer board={board} cuts={ghost.cuts} className="cut-preview" />
                )}
                <WireLayer wires={ghost.wires} side="bottom" highlighted={EMPTY} />
                {ghost.components.map((c) => (
                  <ComponentGraphic
                    key={c.id}
                    visual={visualOf(c, library)}
                    selected={false}
                    netPins={EMPTY}
                    problem={false}
                  />
                ))}
                <WireLayer wires={ghost.wires} side="top" highlighted={EMPTY} />
                {preview.blocked.map((h) => (
                  <circle key={holeKey(h)} className="ghost-bad" cx={h.col} cy={h.row} r={0.35} />
                ))}
              </g>
            )}
            {preview.blob && (
              <BlobShape from={preview.blob.from} to={preview.blob.to} className="blob-preview" />
            )}
            {preview.wire && (
              <line
                className={`wire-preview wire-preview-${preview.wire.side}`}
                x1={preview.wire.from.col}
                y1={preview.wire.from.row}
                x2={preview.wire.to.col}
                y2={preview.wire.to.row}
              />
            )}
            {preview.hoverMarker && hover && (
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
            <ComponentLabel
              key={c.id}
              component={c}
              board={board}
              mirrored={mirrored}
              library={library}
            />
          ))}
        </g>
        <LineControls board={board} mirrored={mirrored} onAsk={setRemoval} />
      </svg>
      {removal && <LineRemoveDialog pending={removal} doc={doc} onClose={() => setRemoval(null)} />}
    </>
  );
}
