import type { Conflict, DerivedModel, Net, Occupant } from '../model/derived';
import type { Board, BoardDocument } from '../model/document';
import { type FootprintLibrary, samePins } from '../model/footprint';
import { type GridPos, type HoleKey, holeKey } from '../model/grid';
import { resolvePins } from './pins';
import { UnionFind } from './union-find';

export function isOnBoard(board: Board, pos: GridPos): boolean {
  return pos.col >= 0 && pos.col < board.cols && pos.row >= 0 && pos.row < board.rows;
}

/** Linear index of a hole; only valid for positions on the board. */
export function holeIndex(board: Board, pos: GridPos): number {
  return pos.row * board.cols + pos.col;
}

export function holeAt(board: Board, index: number): GridPos {
  return { col: index % board.cols, row: Math.floor(index / board.cols) };
}

/** The next hole along the copper strip (may be off the board). */
export function nextAlongStrip(board: Board, pos: GridPos): GridPos {
  return board.stripDirection === 'horizontal'
    ? { col: pos.col + 1, row: pos.row }
    : { col: pos.col, row: pos.row + 1 };
}

/**
 * Derives occupancy, conflicts and nets from a document.
 * Pure function; cheap enough to run after every change for typical board sizes.
 *
 * @param library used only to detect outdated pin snapshots and unknown footprints.
 */
export function derive(doc: BoardDocument, library?: FootprintLibrary): DerivedModel {
  const { board } = doc;
  const holeCount = board.cols * board.rows;
  const conflicts: Conflict[] = [];

  // --- Cuts -------------------------------------------------------------
  const drilled = new Uint8Array(holeCount);
  const gapAfter = new Uint8Array(holeCount);
  for (const cut of doc.cuts) {
    if (!isOnBoard(board, cut.at)) {
      continue;
    }
    const i = holeIndex(board, cut.at);
    if (cut.kind === 'hole') {
      drilled[i] = 1;
    } else {
      gapAfter[i] = 1;
    }
  }

  // --- Occupancy (pins + top-side wire ends) ----------------------------
  const occupancy = new Map<HoleKey, Occupant[]>();
  /** First position seen for each occupied hole key. */
  const positions = new Map<HoleKey, GridPos>();
  const placed: { occupant: Occupant; pos: GridPos }[] = [];
  const addOccupant = (occupant: Occupant, pos: GridPos) => {
    if (!isOnBoard(board, pos)) {
      conflicts.push({ kind: 'off-board', holes: [pos], occupants: [occupant] });
      return;
    }
    placed.push({ occupant, pos });
    const key = holeKey(pos);
    const list = occupancy.get(key);
    if (list) {
      list.push(occupant);
    } else {
      occupancy.set(key, [occupant]);
      positions.set(key, pos);
    }
  };

  const pinsByHole = new Map<number, { componentId: string; pinId: string }[]>();
  for (const component of doc.components) {
    for (const pin of resolvePins(component)) {
      addOccupant({ kind: 'pin', componentId: pin.componentId, pinId: pin.pinId }, pin.pos);
      if (isOnBoard(board, pin.pos)) {
        const i = holeIndex(board, pin.pos);
        const list = pinsByHole.get(i) ?? [];
        list.push({ componentId: pin.componentId, pinId: pin.pinId });
        pinsByHole.set(i, list);
      }
    }
  }

  for (const wire of doc.wires) {
    const ends = [
      { end: 'from' as const, pos: wire.from },
      { end: 'to' as const, pos: wire.to },
    ];
    for (const { end, pos } of ends) {
      const occupant: Occupant = { kind: 'wire', wireId: wire.id, end };
      if (wire.side === 'top') {
        addOccupant(occupant, pos);
      } else if (!isOnBoard(board, pos)) {
        conflicts.push({ kind: 'off-board', holes: [pos], occupants: [occupant] });
      } else {
        // Bottom-side wires do not occupy holes, but still need copper.
        placed.push({ occupant, pos });
      }
    }
  }

  for (const [key, occupants] of occupancy) {
    const pos = positions.get(key);
    if (occupants.length > 1 && pos) {
      conflicts.push({ kind: 'multi-occupied', holes: [pos], occupants });
    }
  }

  const onDrilled = new Map<number, Occupant[]>();
  for (const { occupant, pos } of placed) {
    const i = holeIndex(board, pos);
    if (drilled[i]) {
      const list = onDrilled.get(i) ?? [];
      list.push(occupant);
      onDrilled.set(i, list);
    }
  }
  for (const [i, occupants] of onDrilled) {
    conflicts.push({ kind: 'pin-on-drilled-hole', holes: [holeAt(board, i)], occupants });
  }

  // --- Connectivity -----------------------------------------------------
  const uf = new UnionFind(holeCount);
  for (let i = 0; i < holeCount; i++) {
    if (drilled[i] || gapAfter[i]) {
      continue;
    }
    const next = nextAlongStrip(board, holeAt(board, i));
    if (!isOnBoard(board, next)) {
      continue;
    }
    const j = holeIndex(board, next);
    if (!drilled[j]) {
      uf.union(i, j);
    }
  }

  const wireRoots: { wireId: string; hole: number }[] = [];
  for (const wire of doc.wires) {
    if (!isOnBoard(board, wire.from) || !isOnBoard(board, wire.to)) {
      continue;
    }
    const a = holeIndex(board, wire.from);
    const b = holeIndex(board, wire.to);
    if (!drilled[a] && !drilled[b]) {
      uf.union(a, b);
    }
    // A wire belongs to the net of an end that has copper; with both ends drilled it is in none.
    if (!drilled[a] || !drilled[b]) {
      wireRoots.push({ wireId: wire.id, hole: drilled[a] ? b : a });
    }
  }

  // --- Nets (ids in order of their first hole, deterministic) ----------
  const netIdOfRoot = new Map<number, number>();
  const netHoles: GridPos[][] = [];
  const netPins: { componentId: string; pinId: string }[][] = [];
  const netWires: string[][] = [];
  const netOfHole = new Map<HoleKey, number>();

  for (let i = 0; i < holeCount; i++) {
    const root = uf.find(i);
    let id = netIdOfRoot.get(root);
    if (id === undefined) {
      id = netHoles.length;
      netIdOfRoot.set(root, id);
      netHoles.push([]);
      netPins.push([]);
      netWires.push([]);
    }
    const pos = holeAt(board, i);
    netHoles[id]?.push(pos);
    netOfHole.set(holeKey(pos), id);
    const pins = pinsByHole.get(i);
    if (pins) {
      netPins[id]?.push(...pins);
    }
  }
  for (const { wireId, hole } of wireRoots) {
    const id = netIdOfRoot.get(uf.find(hole));
    if (id !== undefined) {
      netWires[id]?.push(wireId);
    }
  }

  const nets: Net[] = netHoles.map((holes, id) => ({
    id,
    holes,
    pins: netPins[id] ?? [],
    wires: netWires[id] ?? [],
  }));

  // --- Library check ----------------------------------------------------
  const outdatedComponents: string[] = [];
  const unknownFootprints: string[] = [];
  if (library) {
    for (const component of doc.components) {
      const def = library.get(component.footprint);
      if (!def) {
        unknownFootprints.push(component.id);
      } else if (!samePins(component.pins, def.build(component.params).pins)) {
        outdatedComponents.push(component.id);
      }
    }
  }

  return { occupancy, conflicts, nets, netOfHole, outdatedComponents, unknownFootprints };
}

/** Net at a hole, if the hole is on the board. */
export function netAt(model: DerivedModel, pos: GridPos): Net | undefined {
  const id = model.netOfHole.get(holeKey(pos));
  return id === undefined ? undefined : model.nets[id];
}
