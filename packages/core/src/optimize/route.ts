import { bodyAreas } from '../check/collision';
import { derive } from '../derive/derive';
import { internalLinks, resolvePins } from '../derive/pins';
import { UnionFind } from '../derive/union-find';
import { libraryOf } from '../library/custom';
import { copperIndex, holeAt, holeIndex, isOnBoard } from '../model/board';
import type { BoardDocument, Cut, Wire } from '../model/document';
import type { GridPos } from '../model/grid';
import { type CircuitPin, type PinGroups, partitionKey, pinGroups } from './connectivity';

/*
 * Stage 2 of the layout optimization: for a fixed placement of the
 * components, derive the cuts and wires that connect exactly the pins of the
 * target circuit.
 *
 * On boards with copper strips this is nearly deterministic (on perfboard,
 * where every hole is its own piece, only wires remain):
 * - Neighbouring pins on one strip that belong to different nets need a cut
 *   between them. Each such pair needs its own cut, so no layout can do with
 *   fewer cuts for this placement.
 * - The strip pieces that remain are joined by wires: one fewer wire than
 *   pieces for every net, found as a minimum spanning tree by wire length.
 */

export interface RouteOptions {
  /**
   * Check the result against the target circuit (default `true`). Turning it
   * off saves a derivation per call, e.g. in a search that verifies only its
   * final result; `ok` is then always `true`.
   */
  readonly verify?: boolean;
}

export interface RouteResult {
  /** The document with the new cuts and wires; components and board are unchanged. */
  readonly doc: BoardDocument;
  /**
   * Whether the pins of `doc` are connected exactly like the target. `false`
   * if the placement cannot realise it, e.g. pins of different nets share a hole.
   */
  readonly ok: boolean;
}

/** Penalty (in hole steps) for putting a wire end under a component body. */
const UNDER_BODY = 4;

/** Tie-breaker per hole step between a wire end and the nearest pin of its piece. */
const NEAR_PINS = 0.01;

interface Candidate {
  readonly a: number;
  readonly b: number;
  readonly cost: number;
  readonly side: Wire['side'];
}

/**
 * Replaces all cuts and wires of `doc` by the minimal set that realises the
 * circuit `groups` for the current placement.
 *
 * @param groups the target circuit, usually `pinGroups(derive(doc))`.
 * @param newId creates ids for the new cuts and wires.
 */
export function routeForPlacement(
  doc: BoardDocument,
  groups: PinGroups,
  newId: () => string,
  options: RouteOptions = {},
): RouteResult {
  const { board } = doc;
  const count = board.cols * board.rows;
  const groupOfPin = new Map<string, number>();
  groups.forEach((pins, g) => {
    for (const p of pins) {
      groupOfPin.set(`${p.componentId}\u0000${p.pinId}`, g);
    }
  });

  // --- Pins on the board ---------------------------------------------------
  const pins: { hole: number; group: number; ref: CircuitPin }[] = [];
  for (const component of doc.components) {
    for (const pin of resolvePins(component)) {
      const group = groupOfPin.get(`${pin.componentId}\u0000${pin.pinId}`);
      if (group !== undefined && isOnBoard(board, pin.pos)) {
        pins.push({ hole: holeIndex(board, pin.pos), group, ref: pin });
      }
    }
  }
  const pinHoles = new Set(pins.map((p) => p.hole));

  // --- Cuts: between neighbouring pins of different nets on one strip -----
  const copper = copperIndex(board);
  const onStrip = new Map<number, { hole: number; group: number }[]>();
  for (const p of pins) {
    const strip = copper.strip[p.hole] ?? -1;
    if (strip >= 0) {
      const list = onStrip.get(strip) ?? [];
      list.push({ hole: p.hole, group: p.group });
      onStrip.set(strip, list);
    }
  }
  const along = (hole: number) => copper.along[hole] ?? 0;
  const cuts: Cut[] = [];
  const gapAfter = new Uint8Array(count);
  for (const strip of [...onStrip.keys()].sort((x, y) => x - y)) {
    const sorted = (onStrip.get(strip) ?? []).sort((x, y) => along(x.hole) - along(y.hole));
    for (let i = 0; i + 1 < sorted.length; i++) {
      const left = sorted[i];
      const right = sorted[i + 1];
      // Equal positions are the same hole: nothing can separate them.
      if (left && right && left.group !== right.group && left.hole !== right.hole) {
        cuts.push({ id: newId(), kind: 'gap', at: holeAt(board, left.hole) });
        gapAfter[left.hole] = 1;
      }
    }
  }

  // --- Pieces of copper, joined inside parts -------------------------------
  const pieces = new UnionFind(count);
  for (let i = 0; i < count; i++) {
    const next = copper.next[i] ?? -1;
    if (!gapAfter[i] && next >= 0) {
      pieces.union(i, next);
    }
  }
  for (const component of doc.components) {
    for (const [a, b] of internalLinks(component)) {
      if (isOnBoard(board, a) && isOnBoard(board, b)) {
        pieces.union(holeIndex(board, a), holeIndex(board, b));
      }
    }
  }
  const holesOfPiece = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const root = pieces.find(i);
    const list = holesOfPiece.get(root) ?? [];
    list.push(i);
    holesOfPiece.set(root, list);
  }

  // --- Wires: spanning tree over the pieces of each net --------------------
  const library = libraryOf(doc);
  const areas = doc.components.flatMap((c) => bodyAreas(c, library));
  const underBody = (hole: number): boolean => {
    const { col, row } = holeAt(board, hole);
    return areas.some((a) =>
      a.kind === 'rect'
        ? col > a.minX && col < a.maxX && row > a.minY && row < a.maxY
        : Math.hypot(col - a.x, row - a.y) < a.r,
    );
  };
  const used = new Set<number>(pinHoles);
  const wires: Wire[] = [];
  const pinsOfPiece = new Map<number, GridPos[]>();
  for (const p of pins) {
    const root = pieces.find(p.hole);
    const list = pinsOfPiece.get(root) ?? [];
    list.push(holeAt(board, p.hole));
    pinsOfPiece.set(root, list);
  }
  /** Distance to the nearest pin of the piece: among equal wires, stay near the parts. */
  const nearPins = (hole: number, piece: number): number => {
    const at = holeAt(board, hole);
    let best = Number.POSITIVE_INFINITY;
    for (const q of pinsOfPiece.get(piece) ?? []) {
      best = Math.min(best, Math.abs(at.col - q.col) + Math.abs(at.row - q.row));
    }
    return Number.isFinite(best) ? best : 0;
  };

  /** Cheapest wire between two pieces, on holes that are still free; else a bottom wire. */
  const bestWire = (pa: number, pb: number): Candidate => {
    const holesA = holesOfPiece.get(pa) ?? [];
    const holesB = holesOfPiece.get(pb) ?? [];
    const best = (usable: (h: number) => boolean, side: Wire['side']): Candidate | undefined => {
      let result: Candidate | undefined;
      for (const a of holesA.filter(usable)) {
        const pa2 = holeAt(board, a);
        for (const b of holesB.filter(usable)) {
          const pb2 = holeAt(board, b);
          const cost =
            Math.hypot(pa2.col - pb2.col, pa2.row - pb2.row) +
            NEAR_PINS * (nearPins(a, pa) + nearPins(b, pb)) +
            (side === 'top' ? UNDER_BODY * (Number(underBody(a)) + Number(underBody(b))) : 0);
          if (!result || cost < result.cost) {
            result = { a, b, cost, side };
          }
        }
      }
      return result;
    };
    // Top wires need free holes; a wire soldered on the copper side may use any hole.
    return best((h) => !used.has(h), 'top') ?? (best(() => true, 'bottom') as Candidate);
  };

  groups.forEach((_, g) => {
    const roots = [...new Set(pins.filter((p) => p.group === g).map((p) => pieces.find(p.hole)))];
    if (roots.length < 2) {
      return;
    }
    const cache = new Map<string, Candidate>();
    const key = (x: number, y: number) => `${x},${y}`;
    const connected = new Set<number>([roots[0] as number]);
    const rest = new Set<number>(roots.slice(1));
    while (rest.size > 0) {
      let pick: { from: number; to: number; wire: Candidate } | undefined;
      for (const from of connected) {
        for (const to of rest) {
          let wire = cache.get(key(from, to));
          // A cached wire may have lost a hole to another wire since.
          if (wire && wire.side === 'top' && (used.has(wire.a) || used.has(wire.b))) {
            wire = undefined;
          }
          if (!wire) {
            wire = bestWire(from, to);
            cache.set(key(from, to), wire);
          }
          if (!pick || wire.cost < pick.wire.cost) {
            pick = { from, to, wire };
          }
        }
      }
      if (!pick) {
        break;
      }
      const { wire, to } = pick;
      if (wire.side === 'top') {
        used.add(wire.a);
        used.add(wire.b);
      }
      wires.push({
        id: newId(),
        from: holeAt(board, wire.a),
        to: holeAt(board, wire.b),
        side: wire.side,
      });
      connected.add(to);
      rest.delete(to);
    }
  });

  const routed: BoardDocument = { ...doc, cuts, wires };
  const ok =
    options.verify === false || partitionKey(pinGroups(derive(routed))) === partitionKey(groups);
  return { doc: routed, ok };
}
