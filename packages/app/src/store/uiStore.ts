import {
  type Fragment,
  type GridPos,
  type Rect,
  type Rotation,
  type Side,
  samePos,
} from '@board-sketch/core';
import { createStore, useStore } from 'zustand';

export type Tool = 'select' | 'place' | 'paste' | 'cut' | 'wire' | 'blob';

/** What the main area shows. */
export type MainView = 'board' | 'schematic';

/** Visible area: zoom factor relative to "fit board" and the centre in drawing units. */
export interface Camera {
  readonly zoom: number;
  readonly cx: number;
  readonly cy: number;
}

/**
 * Choices for "net labels from n pins": signal nets with at least this many
 * pins are connected by labels instead of wires. `Infinity` = always wire.
 */
export const LABEL_FROM_PINS = [3, 4, 5, 6, 7, 8, 10, 12, Number.POSITIVE_INFINITY] as const;
/** Matches the core default (`maxWiredPins` 6). */
export const DEFAULT_LABEL_FROM_PINS = 7;

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 12;

export interface UiState {
  /** Hole under the pointer. */
  readonly hover: GridPos | null;
  /** Hole whose net is pinned by a click, independent of the pointer. */
  readonly pinned: GridPos | null;
  /** `bottom` shows the copper side, mirrored left–right. */
  readonly view: Side;
  readonly tool: Tool;
  /** Footprint id for the place tool. */
  readonly placeFootprint: string | null;
  readonly placeRotation: Rotation;
  /** Items following the pointer for the paste tool, origin at the pointer. */
  readonly pasteFragment: Fragment | null;
  /** `null` = fit the whole board. */
  readonly camera: Camera | null;
  /**
   * Area to point out briefly on the board (e.g. the item of a layout hint), in
   * grid units; `seq` changes on every call so the marker starts again.
   */
  readonly focus: { readonly rect: Rect; readonly seq: number } | null;
  readonly mainView: MainView;
  /** Camera of the schematic in schematic units; `null` = fit the whole schematic. */
  readonly schematicCamera: Camera | null;
  /** Signal nets with at least this many pins get labels in the schematic. */
  readonly labelFromPins: number;
  /** Guided build: the board shows one step at a time. */
  readonly assembly: boolean;
  /** Cut the strips between the pin rows when placing a DIP IC. */
  readonly autoCutIc: boolean;
  /** The keyboard shortcut overview is open. */
  readonly shortcutHelp: boolean;
  /** The footprint editor is open: for a custom footprint id, or `null` id for a new one. */
  readonly footprintEditor: { readonly id: string | null } | null;

  setHover(pos: GridPos | null): void;
  setPinned(pos: GridPos | null): void;
  setView(view: Side): void;
  setTool(tool: Tool): void;
  startPlacing(footprint: string, rotation: Rotation): void;
  setPlaceRotation(rotation: Rotation): void;
  /** Starts the paste tool with a fragment (also used to rotate the preview). */
  startPasting(fragment: Fragment): void;
  setCamera(camera: Camera | null): void;
  /** Points out an area on the board for a moment. */
  showFocus(rect: Rect): void;
  setMainView(view: MainView): void;
  setSchematicCamera(camera: Camera | null): void;
  setLabelFromPins(pins: number): void;
  setAssembly(on: boolean): void;
  setAutoCutIc(on: boolean): void;
  setShortcutHelp(open: boolean): void;
  openFootprintEditor(id: string | null): void;
  closeFootprintEditor(): void;
}

const same = (a: GridPos | null, b: GridPos | null) => a === b || (!!a && !!b && samePos(a, b));

/** Creates a UI store; the app uses the shared `uiStore`, tests create their own. */
export function createUiStore() {
  return createStore<UiState>()((set, get) => ({
    hover: null,
    pinned: null,
    view: 'top',
    tool: 'select',
    placeFootprint: null,
    placeRotation: 0,
    pasteFragment: null,
    camera: null,
    focus: null,
    mainView: 'board',
    schematicCamera: null,
    labelFromPins: DEFAULT_LABEL_FROM_PINS,
    assembly: false,
    autoCutIc: true,
    shortcutHelp: false,
    footprintEditor: null,
    setHover(hover) {
      if (!same(hover, get().hover)) {
        set({ hover });
      }
    },
    setPinned(pinned) {
      if (!same(pinned, get().pinned)) {
        set({ pinned });
      }
    },
    setView(view) {
      set({ view });
    },
    setTool(tool) {
      set({
        tool,
        ...(tool === 'place' ? {} : { placeFootprint: null }),
        ...(tool === 'paste' ? {} : { pasteFragment: null }),
      });
    },
    startPlacing(placeFootprint, placeRotation) {
      set({ tool: 'place', placeFootprint, placeRotation });
    },
    setPlaceRotation(placeRotation) {
      set({ placeRotation });
    },
    startPasting(pasteFragment) {
      set({ tool: 'paste', placeFootprint: null, pasteFragment });
    },
    setCamera(camera) {
      set({ camera });
    },
    showFocus(rect) {
      set({ focus: { rect, seq: (get().focus?.seq ?? 0) + 1 } });
    },
    setMainView(mainView) {
      // Board tools do not apply to the schematic.
      set(
        mainView === 'schematic'
          ? { mainView, tool: 'select', placeFootprint: null, pasteFragment: null, assembly: false }
          : { mainView },
      );
    },
    setSchematicCamera(schematicCamera) {
      set({ schematicCamera });
    },
    setLabelFromPins(labelFromPins) {
      set({ labelFromPins });
    },
    setAssembly(assembly) {
      set(
        assembly
          ? { assembly, mainView: 'board', tool: 'select', placeFootprint: null, pinned: null }
          : { assembly },
      );
    },
    setAutoCutIc(autoCutIc) {
      set({ autoCutIc });
    },
    setShortcutHelp(shortcutHelp) {
      set({ shortcutHelp });
    },
    openFootprintEditor(id) {
      set({ footprintEditor: { id } });
    },
    closeFootprintEditor() {
      set({ footprintEditor: null });
    },
  }));
}

export type UiStore = ReturnType<typeof createUiStore>;

/** The app-wide UI store. */
export const uiStore = createUiStore();

export function useUiStore<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}
