import {
  addComponent,
  addWire,
  type BoardDocument,
  builtinLibrary,
  canUndo,
  copyItems,
  createComponent,
  createEmptyDocument,
  derive,
  resistorAxial,
  toggleCut,
} from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { createDocumentStore } from '../store/documentStore';
import { createUiStore } from '../store/uiStore';
import {
  BoardGestures,
  type BoardPointer,
  EMPTY_OVERLAY,
  TOOLS,
  type ToolContext,
  type ToolOverlay,
} from './tools';

const board = {
  cols: 20,
  rows: 12,
  type: 'stripboard' as const,
  stripDirection: 'horizontal' as const,
};
const at = (x: number, y: number, additive = false): BoardPointer => ({
  point: { x, y },
  additive,
});

/** A resistor standing from (col, row) to (col, row + pitch). */
function withResistor(doc: BoardDocument, id: string, col: number, row: number): BoardDocument {
  return addComponent(doc, createComponent(doc, resistorAxial, { id, position: { col, row } }));
}

function setup(initial: BoardDocument = createEmptyDocument(board)) {
  const documents = createDocumentStore(initial);
  const ui = createUiStore();
  let overlay: ToolOverlay = EMPTY_OVERLAY;
  let counter = 0;
  const ctx: ToolContext = {
    documents,
    ui,
    newId: () => `id${++counter}`,
    derived: (doc) => derive(doc, builtinLibrary),
    getOverlay: () => overlay,
    setOverlay: (next) => {
      overlay = next;
    },
  };
  const gestures = new BoardGestures(ctx);
  /** Switches the tool the way `BoardView` does. */
  const setTool = (tool: Parameters<typeof gestures.toolChanged>[0]) => {
    const previous = ui.getState().tool;
    ui.getState().setTool(tool);
    if (previous !== tool) {
      gestures.toolChanged(previous);
    }
  };
  const drag = (from: BoardPointer, ...rest: BoardPointer[]) => {
    gestures.down(from);
    for (const p of rest) {
      gestures.move(p);
    }
    gestures.up(rest.at(-1) ?? from);
  };
  return {
    ctx,
    documents,
    ui,
    gestures,
    setTool,
    drag,
    doc: () => documents.getState().history.present,
    selection: () => documents.getState().selection,
    overlay: () => overlay,
  };
}

describe('select tool', () => {
  it('selects the item under the pointer', () => {
    const t = setup(withResistor(createEmptyDocument(board), 'r1', 2, 2));
    t.drag(at(2, 2));
    expect(t.selection().components).toEqual(['r1']);
    expect(canUndo(t.documents.getState().history)).toBe(false);
  });

  it('moves the selection by dragging, as one undo step', () => {
    const t = setup(withResistor(createEmptyDocument(board), 'r1', 2, 2));
    t.drag(at(2, 2), at(3, 2.2), at(4.1, 3), at(5, 3));
    expect(t.doc().components[0]?.position).toEqual({ col: 5, row: 3 });
    t.documents.getState().undo();
    expect(t.doc().components[0]?.position).toEqual({ col: 2, row: 2 });
    expect(canUndo(t.documents.getState().history)).toBe(false);
  });

  it('Escape during a move restores the board without a history entry', () => {
    const t = setup(withResistor(createEmptyDocument(board), 'r1', 2, 2));
    t.gestures.down(at(2, 2));
    t.gestures.move(at(6, 2));
    expect(t.doc().components[0]?.position).toEqual({ col: 6, row: 2 });
    t.gestures.cancel();
    expect(t.doc().components[0]?.position).toEqual({ col: 2, row: 2 });
    expect(canUndo(t.documents.getState().history)).toBe(false);
    expect(t.gestures.dragging).toBe(false);
  });

  it('additive click toggles an item in the selection without moving anything', () => {
    let doc = withResistor(createEmptyDocument(board), 'r1', 2, 2);
    doc = withResistor(doc, 'r2', 6, 2);
    const t = setup(doc);
    t.drag(at(2, 2));
    t.drag(at(6, 2, true));
    expect([...t.selection().components].sort()).toEqual(['r1', 'r2']);
    t.drag(at(2, 2, true));
    expect(t.selection().components).toEqual(['r2']);
  });

  it('band selects the items inside and draws the band while dragging', () => {
    let doc = withResistor(createEmptyDocument(board), 'r1', 2, 2);
    doc = withResistor(doc, 'r2', 10, 2);
    const t = setup(doc);
    t.gestures.down(at(0.5, 0.5));
    t.gestures.move(at(5, 8));
    expect(t.overlay().band).toEqual({ a: { x: 0.5, y: 0.5 }, b: { x: 5, y: 8 } });
    t.gestures.up(at(5, 8));
    expect(t.overlay().band).toBeNull();
    expect(t.selection().components).toEqual(['r1']);

    // Additive band keeps the previous selection.
    t.drag(at(8.5, 0.5, true), at(12, 8, true));
    expect([...t.selection().components].sort()).toEqual(['r1', 'r2']);
  });

  it('click on an empty spot clears the selection and pins the net there, a second click releases it', () => {
    const t = setup(withResistor(createEmptyDocument(board), 'r1', 2, 2));
    t.drag(at(2, 2));
    expect(t.selection().components).toEqual(['r1']);

    // Same strip as pin 1, away from the component.
    t.drag(at(8, 2));
    expect(t.selection().components).toEqual([]);
    expect(t.ui.getState().pinned).toEqual({ col: 8, row: 2 });

    t.drag(at(9, 2));
    expect(t.ui.getState().pinned).toBeNull();
  });
});

describe('select tool – wire ends', () => {
  const withWire = () =>
    addWire(createEmptyDocument(board), {
      id: 'w',
      from: { col: 2, row: 2 },
      to: { col: 6, row: 2 },
      side: 'top',
    });

  it('dragging a wire end moves only that end, as one undo step', () => {
    const t = setup(withWire());
    t.drag(at(6.1, 2), at(7, 3), at(8, 5));
    expect(t.doc().wires[0]).toMatchObject({ from: { col: 2, row: 2 }, to: { col: 8, row: 5 } });
    expect(t.selection().wires).toEqual(['w']);
    t.documents.getState().undo();
    expect(t.doc().wires[0]).toMatchObject({ from: { col: 2, row: 2 }, to: { col: 6, row: 2 } });
    expect(canUndo(t.documents.getState().history)).toBe(false);
  });

  it('dragging the start end keeps the other end', () => {
    const t = setup(withWire());
    t.drag(at(2, 2), at(2, 7));
    expect(t.doc().wires[0]).toMatchObject({ from: { col: 2, row: 7 }, to: { col: 6, row: 2 } });
  });

  it('dragging the middle of a wire still moves the whole wire', () => {
    const t = setup(withWire());
    t.drag(at(4, 2), at(4, 4));
    expect(t.doc().wires[0]).toMatchObject({ from: { col: 2, row: 4 }, to: { col: 6, row: 4 } });
  });

  it('an end dragged onto the other end or off the board stays at the last valid hole', () => {
    const t = setup(withWire());
    t.gestures.down(at(6, 2));
    t.gestures.move(at(2, 2));
    expect(t.doc().wires[0]?.to).toEqual({ col: 6, row: 2 });
    t.gestures.move(at(4, 3));
    t.gestures.move(at(40, 3));
    expect(t.doc().wires[0]?.to).toEqual({ col: 4, row: 3 });
    t.gestures.up(at(40, 3));
  });

  it('Escape while dragging a wire end restores the wire without a history entry', () => {
    const t = setup(withWire());
    t.gestures.down(at(6, 2));
    t.gestures.move(at(9, 9));
    t.gestures.cancel();
    expect(t.doc().wires[0]?.to).toEqual({ col: 6, row: 2 });
    expect(canUndo(t.documents.getState().history)).toBe(false);
  });

  it('a click on a wire end selects the wire without changing it', () => {
    const t = setup(withWire());
    t.drag(at(6, 2));
    expect(t.selection().wires).toEqual(['w']);
    expect(canUndo(t.documents.getState().history)).toBe(false);
  });
});

describe('place tool', () => {
  it('places the chosen footprint at the snapped position', () => {
    const t = setup();
    t.ui.getState().startPlacing('resistor-axial', 0);
    t.gestures.down(at(3.2, 4.4));
    expect(t.gestures.dragging).toBe(false);
    const [placed] = t.doc().components;
    expect(placed?.footprint).toBe('resistor-axial');
    expect(placed?.position).toEqual({ col: 3, row: 4 });
  });

  it('cuts the strips under a DIP IC in the same undo step', () => {
    const t = setup();
    t.ui.getState().startPlacing('dip', 0);
    t.gestures.down(at(4, 3));
    expect(t.doc().components).toHaveLength(1);
    expect(t.doc().cuts.length).toBeGreaterThan(0);
    t.documents.getState().undo();
    expect(t.doc().components).toHaveLength(0);
    expect(t.doc().cuts).toHaveLength(0);
  });

  it('does not cut when automatic cuts are off', () => {
    const t = setup();
    t.ui.getState().setAutoCutIc(false);
    t.ui.getState().startPlacing('dip', 0);
    t.gestures.down(at(4, 3));
    expect(t.doc().cuts).toHaveLength(0);
  });

  it('previews the component and marks pins on used, drilled or missing holes', () => {
    let doc = withResistor(createEmptyDocument(board), 'r1', 2, 2);
    doc = toggleCut(doc, { id: 'k1', kind: 'hole', at: { col: 6, row: 2 } });
    const t = setup(doc);
    t.ui.getState().startPlacing('resistor-axial', 0);
    const previewAt = (col: number, row: number) =>
      TOOLS.place.preview({
        doc: t.doc(),
        model: t.ctx.derived(t.doc()),
        ui: { ...t.ui.getState(), hover: { col, row } },
        pointer: { x: col, y: row },
        overlay: EMPTY_OVERLAY,
      });

    const free = previewAt(10, 2);
    expect(free.ghost?.components).toHaveLength(1);
    expect(free.blocked).toEqual([]);
    expect(free.hoverMarker).toBe(false);

    expect(previewAt(2, 2).blocked).toContainEqual({ col: 2, row: 2 });
    expect(previewAt(6, 2).blocked).toContainEqual({ col: 6, row: 2 });
    expect(previewAt(10, board.rows - 1).blocked.length).toBeGreaterThan(0);
  });
});

describe('paste tool', () => {
  it('pastes at the pointer, selects the copy and returns to the select tool', () => {
    const source = withResistor(createEmptyDocument(board), 'r1', 0, 0);
    const fragment = copyItems(source, { components: ['r1'], wires: [], cuts: [] });
    const t = setup();
    t.ui.getState().startPasting(fragment);

    const preview = TOOLS.paste.preview({
      doc: t.doc(),
      model: t.ctx.derived(t.doc()),
      ui: { ...t.ui.getState(), hover: { col: 5, row: 4 } },
      pointer: { x: 5, y: 4 },
      overlay: EMPTY_OVERLAY,
    });
    const offset = fragment.components[0]?.position ?? { col: 0, row: 0 };
    expect(preview.ghost?.components[0]?.position).toEqual({
      col: offset.col + 5,
      row: offset.row + 4,
    });

    t.gestures.down(at(5, 4));
    expect(t.doc().components).toHaveLength(1);
    expect(t.selection().components).toEqual([t.doc().components[0]?.id]);
    expect(t.ui.getState().tool).toBe('select');
    expect(t.ui.getState().pasteFragment).toBeNull();
  });
});

describe('cut tool', () => {
  it('toggles the cut under the pointer and previews it', () => {
    const t = setup();
    t.setTool('cut');
    const preview = TOOLS.cut.preview({
      doc: t.doc(),
      model: t.ctx.derived(t.doc()),
      ui: t.ui.getState(),
      pointer: { x: 3.5, y: 2 },
      overlay: EMPTY_OVERLAY,
    });
    expect(preview.cut).toMatchObject({ kind: 'gap', at: { col: 3, row: 2 } });

    t.gestures.down(at(3.5, 2));
    t.gestures.up(at(3.5, 2));
    expect(t.doc().cuts).toMatchObject([{ kind: 'gap', at: { col: 3, row: 2 } }]);

    t.gestures.down(at(3.5, 2));
    expect(t.doc().cuts).toEqual([]);
  });
});

describe('solder blob tool', () => {
  it('toggles a blob between the two holes around the pointer and previews it', () => {
    const t = setup();
    t.setTool('blob');
    const preview = TOOLS.blob.preview({
      doc: t.doc(),
      model: t.ctx.derived(t.doc()),
      ui: t.ui.getState(),
      pointer: { x: 4, y: 2.5 },
      overlay: EMPTY_OVERLAY,
    });
    expect(preview.blob).toEqual({ from: { col: 4, row: 2 }, to: { col: 4, row: 3 } });

    t.gestures.down(at(4, 2.5));
    t.gestures.up(at(4, 2.5));
    expect(t.doc().wires).toMatchObject([
      { from: { col: 4, row: 2 }, to: { col: 4, row: 3 }, side: 'bottom', blob: true },
    ]);

    t.gestures.down(at(4, 2.5));
    expect(t.doc().wires).toEqual([]);
  });

  it('does nothing on a breadboard', () => {
    const t = setup(createEmptyDocument({ ...board, cols: 30, rows: 17, type: 'breadboard' }));
    t.setTool('blob');
    t.gestures.down(at(4, 2.5));
    expect(t.doc().wires).toEqual([]);
  });
});

describe('wire tool', () => {
  it('creates a wire by dragging from hole to hole, on the side being viewed', () => {
    const t = setup();
    t.setTool('wire');
    t.ui.getState().setView('bottom');
    t.drag(at(1, 1), at(2.6, 1.2), at(4.2, 3.1));
    expect(t.doc().wires).toMatchObject([
      { from: { col: 1, row: 1 }, to: { col: 4, row: 3 }, side: 'bottom' },
    ]);
    expect(t.overlay().wireStart).toBeNull();
  });

  it('creates a wire with two clicks and previews it in between', () => {
    const t = setup();
    t.setTool('wire');
    t.drag(at(1, 1));
    expect(t.doc().wires).toEqual([]);
    expect(t.overlay().wireStart).toEqual({ col: 1, row: 1 });

    const preview = TOOLS.wire.preview({
      doc: t.doc(),
      model: t.ctx.derived(t.doc()),
      ui: { ...t.ui.getState(), hover: { col: 5, row: 1 } },
      pointer: { x: 5, y: 1 },
      overlay: t.overlay(),
    });
    expect(preview.wire).toEqual({ from: { col: 1, row: 1 }, to: { col: 5, row: 1 }, side: 'top' });

    t.drag(at(5, 1));
    expect(t.doc().wires).toMatchObject([{ from: { col: 1, row: 1 }, to: { col: 5, row: 1 } }]);
  });

  it('ignores presses outside the board', () => {
    const t = setup();
    t.setTool('wire');
    t.drag(at(-3, 1), at(4, 1));
    expect(t.doc().wires).toEqual([]);
    expect(t.overlay().wireStart).toBeNull();
  });

  it('drops a half-drawn wire on Escape and when the tool changes', () => {
    const t = setup();
    t.setTool('wire');
    t.drag(at(1, 1));
    t.gestures.cancel();
    expect(t.overlay().wireStart).toBeNull();

    t.drag(at(1, 1));
    t.setTool('select');
    t.setTool('wire');
    expect(t.overlay().wireStart).toBeNull();
    t.drag(at(5, 1));
    expect(t.doc().wires).toEqual([]);
  });
});

describe('gesture controller', () => {
  it('aborts a running move when the tool changes', () => {
    const t = setup(withResistor(createEmptyDocument(board), 'r1', 2, 2));
    t.gestures.down(at(2, 2));
    t.gestures.move(at(7, 2));
    t.setTool('wire');
    expect(t.gestures.dragging).toBe(false);
    expect(t.doc().components[0]?.position).toEqual({ col: 2, row: 2 });
    // The release that follows belongs to no tool.
    t.gestures.up(at(7, 2));
    expect(t.doc().wires).toEqual([]);
  });

  it('moves the wire endpoints with the selection', () => {
    let doc = createEmptyDocument(board);
    doc = addWire(doc, { id: 'w1', from: { col: 1, row: 5 }, to: { col: 4, row: 5 }, side: 'top' });
    const t = setup(doc);
    t.drag(at(2.5, 5), at(2.5, 7));
    expect(t.doc().wires).toMatchObject([{ from: { col: 1, row: 7 }, to: { col: 4, row: 7 } }]);
  });
});
