import {
  addComponent,
  addPos,
  addWire,
  type Board,
  type BoardDocument,
  blobTarget,
  type ComponentInstance,
  type Cut,
  createComponent,
  cutStripsUnderIcs,
  cutTarget,
  type DerivedModel,
  defaultParams,
  EMPTY_SELECTION,
  type GridPos,
  hitTest,
  holeKey,
  isOnBoard,
  isSelected,
  itemsInRect,
  libraryOf,
  mergeSelections,
  moveItems,
  moveWireEnd,
  netAt,
  type Point,
  pasteItems,
  resolvePins,
  type Side,
  samePos,
  selectionOf,
  snap,
  toggleBlob,
  toggleCut,
  toggleInSelection,
  type Wire,
  wireEndAt,
} from '@board-sketch/core';
import type { DocumentStore } from '../store/documentStore';
import type { Tool, UiState, UiStore } from '../store/uiStore';

/*
 * Pointer handling of the board tools, kept free of DOM and React so it can be tested directly.
 * Each tool is one handler object with its gesture steps (`down`, `move`, `up`, `cancel`) and
 * its preview. `BoardView` converts pointer events to grid coordinates, handles panning and
 * forwards everything else to a `BoardGestures` controller.
 */

/** A pointer position on the board, in grid units (not mirrored). */
export interface BoardPointer {
  readonly point: Point;
  /** Shift, Ctrl or ⌘ held: add to the selection instead of replacing it. */
  readonly additive: boolean;
}

/** Rubber band of the select tool, from the press point to the pointer. */
export interface SelectionBand {
  readonly a: Point;
  readonly b: Point;
}

/** Transient tool state that is drawn on top of the board. */
export interface ToolOverlay {
  readonly band: SelectionBand | null;
  /** First hole of a wire that is being drawn. */
  readonly wireStart: GridPos | null;
}

export const EMPTY_OVERLAY: ToolOverlay = { band: null, wireStart: null };

/** A running drag, started by a tool's `down`. */
export type ToolDrag =
  | { readonly kind: 'move'; readonly start: GridPos; readonly moved: boolean }
  | { readonly kind: 'band'; readonly start: Point; readonly additive: boolean }
  | { readonly kind: 'wire-end'; readonly wireId: string; readonly end: 'from' | 'to' }
  | { readonly kind: 'wire' };

/** What the tools act on. */
export interface ToolContext {
  readonly documents: DocumentStore;
  readonly ui: UiStore;
  /** Id for new document items. */
  readonly newId: () => string;
  /** Derived data of a document version (nets for click-to-pin). */
  readonly derived: (doc: BoardDocument) => DerivedModel;
  getOverlay(): ToolOverlay;
  setOverlay(overlay: ToolOverlay): void;
}

/** Everything a tool may draw as a preview. */
export interface ToolPreview {
  /** Items following the pointer, drawn translucent. */
  readonly ghost: {
    readonly components: readonly ComponentInstance[];
    readonly wires: readonly Wire[];
    readonly cuts: readonly Cut[];
  } | null;
  /** Holes the ghost cannot use (off the board, occupied or drilled). */
  readonly blocked: readonly GridPos[];
  /** The cut a click would toggle. */
  readonly cut: Cut | null;
  /** The wire a release would create. */
  readonly wire: { readonly from: GridPos; readonly to: GridPos; readonly side: Side } | null;
  /** The solder blob a click would toggle. */
  readonly blob: { readonly from: GridPos; readonly to: GridPos } | null;
  /** Mark the hole under the pointer. */
  readonly hoverMarker: boolean;
}

export const NO_PREVIEW: ToolPreview = {
  ghost: null,
  blocked: [],
  cut: null,
  wire: null,
  blob: null,
  hoverMarker: true,
};

export interface ToolPreviewInput {
  readonly doc: BoardDocument;
  readonly model: DerivedModel;
  readonly ui: Pick<
    UiState,
    'placeFootprint' | 'placeRotation' | 'pasteFragment' | 'view' | 'hover'
  >;
  /** Pointer in grid units, `null` outside the board view. */
  readonly pointer: Point | null;
  readonly overlay: ToolOverlay;
}

export interface ToolHandler {
  /** Primary button pressed. Returns the drag that follows, if any. */
  down(ctx: ToolContext, pointer: BoardPointer): ToolDrag | null;
  /** Pointer moved during a drag started by this tool. Returns the updated drag. */
  move(ctx: ToolContext, drag: ToolDrag, pointer: BoardPointer): ToolDrag;
  /** Button released at the end of a drag started by this tool. */
  up(ctx: ToolContext, drag: ToolDrag, pointer: BoardPointer): void;
  /** Escape or tool switch: drop transient state, undo a running gesture. */
  cancel(ctx: ToolContext, drag: ToolDrag | null): void;
  preview(input: ToolPreviewInput): ToolPreview;
}

/** Hole under a point, `null` if it is off the board. */
export function holeAt(board: Board, p: Point): GridPos | null {
  const h = snap(p);
  return isOnBoard(board, h) ? h : null;
}

/** A press and release closer than this (grid units) is a click, not a band. */
const CLICK_TOLERANCE = 0.25;

const noDrag = (_ctx: ToolContext, drag: ToolDrag) => drag;
const nothing = () => {};

// --- Select ------------------------------------------------------------------

export const selectTool: ToolHandler = {
  down(ctx, { point, additive }) {
    const store = ctx.documents.getState();
    const hit = hitTest(store.history.present, point);
    if (!hit) {
      ctx.setOverlay({ ...ctx.getOverlay(), band: { a: point, b: point } });
      return { kind: 'band', start: point, additive };
    }
    // Pressing on a wire end drags only that end; the other end stays in its hole.
    const end =
      !additive && hit.kind === 'wire' ? wireEndAt(store.history.present, hit.id, point) : null;
    if (hit.kind === 'wire' && end) {
      store.select(selectionOf(hit));
      store.beginGesture();
      return { kind: 'wire-end', wireId: hit.id, end };
    }
    if (additive) {
      store.select(toggleInSelection(store.selection, hit));
    } else if (!isSelected(store.selection, hit)) {
      store.select(selectionOf(hit));
    }
    if (!isSelected(ctx.documents.getState().selection, hit)) {
      return null;
    }
    store.beginGesture();
    return { kind: 'move', start: snap(point), moved: false };
  },

  move(ctx, drag, { point }) {
    if (drag.kind === 'band') {
      ctx.setOverlay({ ...ctx.getOverlay(), band: { a: drag.start, b: point } });
      return drag;
    }
    if (drag.kind === 'wire-end') {
      const store = ctx.documents.getState();
      const hole = holeAt(store.history.present.board, point);
      if (hole) {
        const { wireId, end } = drag;
        // Applied to the state at gesture start: a hole the end cannot use (the other end)
        // leaves it where it started.
        store.updateGesture((doc) => moveWireEnd(doc, wireId, end, hole));
      }
      return drag;
    }
    if (drag.kind !== 'move') {
      return drag;
    }
    const now = snap(point);
    const delta = { col: now.col - drag.start.col, row: now.row - drag.start.row };
    if (!drag.moved && delta.col === 0 && delta.row === 0) {
      return drag;
    }
    const store = ctx.documents.getState();
    const selection = store.selection;
    store.updateGesture((doc) => moveItems(doc, selection, delta));
    return drag.moved ? drag : { ...drag, moved: true };
  },

  up(ctx, drag, { point }) {
    const store = ctx.documents.getState();
    if (drag.kind === 'move' || drag.kind === 'wire-end') {
      store.endGesture();
      return;
    }
    if (drag.kind !== 'band') {
      return;
    }
    ctx.setOverlay({ ...ctx.getOverlay(), band: null });
    const small =
      Math.abs(point.x - drag.start.x) < CLICK_TOLERANCE &&
      Math.abs(point.y - drag.start.y) < CLICK_TOLERANCE;
    if (small) {
      // Click on an empty spot: clear the selection and pin / release the net there.
      if (!drag.additive) {
        store.select(EMPTY_SELECTION);
      }
      const doc = store.history.present;
      const model = ctx.derived(doc);
      const ui = ctx.ui.getState();
      const hole = holeAt(doc.board, point);
      const net = hole ? netAt(model, hole) : undefined;
      const pinnedNet = ui.pinned ? netAt(model, ui.pinned) : undefined;
      ui.setPinned(hole && net && net.id !== pinnedNet?.id ? hole : null);
      return;
    }
    const inside = itemsInRect(store.history.present, {
      minX: Math.min(drag.start.x, point.x),
      minY: Math.min(drag.start.y, point.y),
      maxX: Math.max(drag.start.x, point.x),
      maxY: Math.max(drag.start.y, point.y),
    });
    store.select(drag.additive ? mergeSelections(store.selection, inside) : inside);
  },

  cancel(ctx, drag) {
    if (drag?.kind === 'move' || drag?.kind === 'wire-end') {
      ctx.documents.getState().cancelGesture();
    }
    ctx.setOverlay({ ...ctx.getOverlay(), band: null });
  },

  preview: () => NO_PREVIEW,
};

// --- Place -------------------------------------------------------------------

/** The component the place tool would create at `position`, or `null`. */
export function placementGhost(
  doc: BoardDocument,
  ui: ToolPreviewInput['ui'],
  position: GridPos | null,
): ComponentInstance | null {
  const def = ui.placeFootprint ? libraryOf(doc).get(ui.placeFootprint) : undefined;
  if (!def || !position) {
    return null;
  }
  const params = defaultParams(def);
  return {
    id: 'ghost',
    footprint: def.id,
    params,
    pins: def.build(params).pins,
    position,
    rotation: ui.placeRotation,
    designator: '',
  };
}

/** Pins of `component` that would end up off the board, on a used or on a drilled hole. */
export function blockedPins(
  doc: BoardDocument,
  model: DerivedModel,
  component: ComponentInstance,
): GridPos[] {
  const drilled = new Set(doc.cuts.filter((c) => c.kind === 'hole').map((c) => holeKey(c.at)));
  return resolvePins(component)
    .map((p) => p.pos)
    .filter(
      (p) => !isOnBoard(doc.board, p) || model.occupancy.has(holeKey(p)) || drilled.has(holeKey(p)),
    );
}

export const placeTool: ToolHandler = {
  down(ctx, { point }) {
    const ui = ctx.ui.getState();
    const doc = ctx.documents.getState().history.present;
    const def = ui.placeFootprint ? libraryOf(doc).get(ui.placeFootprint) : undefined;
    if (!def) {
      return null;
    }
    const position = snap(point);
    const { autoCutIc, placeRotation } = ui;
    // Placement and the cuts under an IC form one undo step.
    ctx.documents.getState().apply((doc) => {
      const component = createComponent(doc, def, {
        id: ctx.newId(),
        position,
        rotation: placeRotation,
      });
      const placed = addComponent(doc, component);
      return autoCutIc ? cutStripsUnderIcs(placed, [component.id], ctx.newId) : placed;
    });
    return null;
  },
  move: noDrag,
  up: nothing,
  cancel: nothing,

  preview({ doc, model, ui }) {
    const ghost = placementGhost(doc, ui, ui.hover);
    if (!ghost) {
      return { ...NO_PREVIEW, hoverMarker: false };
    }
    return {
      ...NO_PREVIEW,
      ghost: { components: [ghost], wires: [], cuts: [] },
      blocked: blockedPins(doc, model, ghost),
      hoverMarker: false,
    };
  },
};

// --- Paste -------------------------------------------------------------------

export const pasteTool: ToolHandler = {
  down(ctx, { point }) {
    const ui = ctx.ui.getState();
    const fragment = ui.pasteFragment;
    if (!fragment) {
      return null;
    }
    const store = ctx.documents.getState();
    const offset = snap(point);
    let pasted = store.selection;
    store.apply((doc) => {
      const result = pasteItems(doc, fragment, offset, ctx.newId);
      pasted = result.selection;
      return result.doc;
    });
    ctx.documents.getState().select(pasted);
    ui.setTool('select');
    return null;
  },
  move: noDrag,
  up: nothing,
  cancel: nothing,

  preview({ ui }) {
    const { pasteFragment: fragment, hover } = ui;
    if (!fragment || !hover) {
      return { ...NO_PREVIEW, hoverMarker: false };
    }
    return {
      ...NO_PREVIEW,
      ghost: {
        components: fragment.components.map((c) => ({
          ...c,
          position: addPos(c.position, hover),
        })),
        wires: fragment.wires.map((w) => ({
          ...w,
          from: addPos(w.from, hover),
          to: addPos(w.to, hover),
        })),
        cuts: fragment.cuts.map((k) => ({ ...k, at: addPos(k.at, hover) })),
      },
      hoverMarker: false,
    };
  },
};

// --- Cut ---------------------------------------------------------------------

export const cutTool: ToolHandler = {
  down(ctx, { point }) {
    const store = ctx.documents.getState();
    const target = cutTarget(store.history.present.board, point);
    if (target) {
      store.apply((doc) => toggleCut(doc, { id: ctx.newId(), ...target }));
    }
    return null;
  },
  move: noDrag,
  up: nothing,
  cancel: nothing,

  preview({ doc, pointer }) {
    const target = pointer ? cutTarget(doc.board, pointer) : null;
    return { ...NO_PREVIEW, cut: target && { id: 'preview', ...target } };
  },
};

// --- Solder blob -------------------------------------------------------------

/** Click between two adjacent holes to add a solder blob there, or to remove it. */
export const blobTool: ToolHandler = {
  down(ctx, { point }) {
    const store = ctx.documents.getState();
    const target = blobTarget(store.history.present.board, point);
    if (target) {
      store.apply((doc) => toggleBlob(doc, { id: ctx.newId(), ...target }));
    }
    return null;
  },
  move: noDrag,
  up: nothing,
  cancel: nothing,

  preview({ doc, pointer }) {
    const target = pointer ? blobTarget(doc.board, pointer) : null;
    // Only where a click changes something (not between holes a strip already joins).
    const changes = target !== null && toggleBlob(doc, { id: '', ...target }) !== doc;
    return { ...NO_PREVIEW, blob: changes ? target : null };
  },
};

// --- Wire --------------------------------------------------------------------

/**
 * Drag from hole to hole, or click the start and then the end hole.
 * Releasing on the start hole keeps it, so the next click finishes the wire.
 */
export const wireTool: ToolHandler = {
  down(ctx, { point }) {
    const hole = holeAt(ctx.documents.getState().history.present.board, point);
    if (!hole) {
      return null;
    }
    const overlay = ctx.getOverlay();
    if (!overlay.wireStart) {
      ctx.setOverlay({ ...overlay, wireStart: hole });
    }
    return { kind: 'wire' };
  },
  move: noDrag,

  up(ctx, _drag, { point }) {
    const store = ctx.documents.getState();
    const hole = holeAt(store.history.present.board, point);
    const from = ctx.getOverlay().wireStart;
    if (!from || !hole || samePos(hole, from)) {
      return;
    }
    // The side being looked at: copper-side view draws solder bridges.
    const side = ctx.ui.getState().view;
    store.apply((doc) => addWire(doc, { id: ctx.newId(), from, to: hole, side }));
    ctx.setOverlay({ ...ctx.getOverlay(), wireStart: null });
  },

  cancel(ctx) {
    ctx.setOverlay({ ...ctx.getOverlay(), wireStart: null });
  },

  preview({ ui, overlay }) {
    const from = overlay.wireStart;
    const to = ui.hover;
    return { ...NO_PREVIEW, wire: from && to ? { from, to, side: ui.view } : null };
  },
};

export const TOOLS: Readonly<Record<Tool, ToolHandler>> = {
  select: selectTool,
  place: placeTool,
  paste: pasteTool,
  cut: cutTool,
  wire: wireTool,
  blob: blobTool,
};

/**
 * Routes pointer input to the active tool and remembers the running drag.
 * A drag always ends with the tool that started it, even if the tool changes meanwhile.
 */
export class BoardGestures {
  private drag: { readonly tool: Tool; readonly state: ToolDrag } | null = null;

  constructor(private readonly ctx: ToolContext) {}

  /** Whether a drag is running. */
  get dragging(): boolean {
    return this.drag !== null;
  }

  down(pointer: BoardPointer): void {
    const tool = this.ctx.ui.getState().tool;
    const state = TOOLS[tool].down(this.ctx, pointer);
    this.drag = state && { tool, state };
  }

  move(pointer: BoardPointer): void {
    if (this.drag) {
      const { tool, state } = this.drag;
      this.drag = { tool, state: TOOLS[tool].move(this.ctx, state, pointer) };
    }
  }

  up(pointer: BoardPointer): void {
    const drag = this.drag;
    this.drag = null;
    if (drag) {
      TOOLS[drag.tool].up(this.ctx, drag.state, pointer);
    }
  }

  /** Escape: aborts the running drag and drops what the tool started. */
  cancel(): void {
    const drag = this.drag;
    this.drag = null;
    const tool = drag?.tool ?? this.ctx.ui.getState().tool;
    TOOLS[tool].cancel(this.ctx, drag?.state ?? null);
  }

  /**
   * Called when the active tool changes: the previous tool drops its transient state
   * (e.g. a half-drawn wire), and a drag it started is aborted.
   */
  toolChanged(previous: Tool): void {
    if (this.drag?.tool === previous) {
      this.cancel();
    } else {
      TOOLS[previous].cancel(this.ctx, null);
    }
  }
}
