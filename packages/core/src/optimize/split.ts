import { builtinLibrary } from '../library/builtin';
import type { BoardDocument, ComponentInstance } from '../model/document';
import { samePins } from '../model/footprint';
import { addPos, rotateOffset, samePos } from '../model/grid';
import type { PinGroups } from './connectivity';

/*
 * Splitting connectors for the placement search: a pin header or a screw
 * terminal block is a row of identical positions that can be broken into
 * shorter pieces (or snapped apart), which gives the search more freedom.
 *
 * While searching, every splittable part is a list of independent pieces.
 * Before a placement is scored, pieces that lie exactly where they would
 * lie in the unbroken part are merged again, so a part that was not really
 * split comes out unchanged (same id, designator and pins).
 */

/** Fewest pins in one piece, by footprint: terminal blocks come in pairs at least. */
const SPLITTABLE: Readonly<Record<string, number>> = { 'pin-header': 1, 'terminal-block': 2 };

/** Cost of every part that has to be bought (and soldered) in addition to the unbroken one. */
export const PIECE_PENALTY = 1;

interface Piece {
  readonly origin: ComponentInstance;
  /** Index of the first pin of the origin in this piece. */
  readonly start: number;
  readonly count: number;
}

export interface Normalized {
  /** The parts as they would be built: contiguous pieces merged. */
  readonly components: readonly ComponentInstance[];
  /** The circuit in terms of the pins of `components`. */
  readonly groups: PinGroups;
  /** Number of extra parts caused by splitting. */
  readonly extra: number;
  /** Number of original parts that are split. */
  readonly split: number;
}

export interface Plan {
  /** The parts to search with; pieces replace the splittable parts. */
  readonly components: readonly ComponentInstance[];
  /** Turns a placement of those parts into the parts to build and the circuit they realise. */
  normalize(components: readonly ComponentInstance[]): Normalized;
}

/** Whether a part can be broken into pieces: a known row footprint with an intact pin snapshot. */
function splittable(c: ComponentInstance): number | undefined {
  const min = SPLITTABLE[c.footprint];
  const def = builtinLibrary.get(c.footprint);
  if (min === undefined || !def || c.pins.length < 2 * min) {
    return undefined;
  }
  return samePins(c.pins, def.build(c.params).pins) ? min : undefined;
}

/** Sizes of the pieces: as small as allowed, the last one takes the rest. */
function pieceSizes(pins: number, min: number): number[] {
  const count = Math.floor(pins / min);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? pins - min * i : min));
}

const pieceId = (origin: ComponentInstance, start: number) => `${origin.id}~${start}`;

/** Letter suffix for the designators of the pieces of a split part: a, b, … z, then numbers. */
const suffix = (i: number) => (i < 26 ? String.fromCharCode(97 + i) : String(i + 1));

/** A piece of an origin together with where the search put it. */
interface Placed {
  readonly piece: Piece;
  readonly component: ComponentInstance;
}

/** Pins of a row footprint with `count` pins. */
function rowPins(origin: ComponentInstance, count: number) {
  return builtinLibrary.get(origin.footprint)?.build({ ...origin.params, pins: count }).pins ?? [];
}

/** Whether `item` lies exactly where it would in the unbroken part, after `last`. */
function continues(origin: ComponentInstance, last: Placed, item: Placed): boolean {
  const here = origin.pins[item.piece.start]?.offset;
  const before = origin.pins[last.piece.start]?.offset;
  if (!here || !before || last.component.rotation !== item.component.rotation) {
    return false;
  }
  const step = rotateOffset(
    { col: here.col - before.col, row: here.row - before.row },
    item.component.rotation,
  );
  const expected = addPos(last.component.position, step);
  return samePos(item.component.position, expected);
}

/**
 * Prepares the splitting of the unlocked pin headers and terminal blocks of
 * `doc`. Without any such part (or with `enabled` off) the plan leaves the
 * parts and the circuit as they are.
 */
export function planPieces(
  doc: BoardDocument,
  groups: PinGroups,
  locked: ReadonlySet<string>,
  enabled: boolean,
): Plan {
  const pieces = new Map<string, Piece>();
  const components: ComponentInstance[] = [];
  const origins = new Map<string, ComponentInstance>();
  for (const c of doc.components) {
    const min = enabled && !locked.has(c.id) ? splittable(c) : undefined;
    if (min === undefined) {
      components.push(c);
      continue;
    }
    origins.set(c.id, c);
    let start = 0;
    for (const count of pieceSizes(c.pins.length, min)) {
      const first = c.pins[start]?.offset ?? { col: 0, row: 0 };
      const piece: ComponentInstance = {
        ...c,
        id: pieceId(c, start),
        params: { ...c.params, pins: count },
        pins: rowPins(c, count),
        position: addPos(c.position, rotateOffset(first, c.rotation)),
      };
      pieces.set(piece.id, { origin: c, start, count });
      components.push(piece);
      start += count;
    }
  }
  if (origins.size === 0) {
    return {
      components: doc.components,
      normalize: (placed) => ({ components: placed, groups, extra: 0, split: 0 }),
    };
  }

  return {
    components,
    normalize(placed) {
      // Pieces of one origin are handled together, at the place of its first piece.
      const byOrigin = new Map<string, Placed[]>();
      const order: (ComponentInstance | string)[] = [];
      for (const c of placed) {
        const piece = pieces.get(c.id);
        if (!piece) {
          order.push(c);
          continue;
        }
        const list = byOrigin.get(piece.origin.id);
        if (list) {
          list.push({ piece, component: c });
        } else {
          byOrigin.set(piece.origin.id, [{ piece, component: c }]);
          order.push(piece.origin.id);
        }
      }
      const where = new Map<string, { id: string; pinId: string }>();
      const built = new Map<string, ComponentInstance[]>();
      let extra = 0;
      let split = 0;
      for (const [originId, list] of byOrigin) {
        const origin = origins.get(originId) as ComponentInstance;
        list.sort((a, b) => a.piece.start - b.piece.start);
        // Runs of pieces that lie exactly like in the unbroken part.
        const runs: Placed[][] = [];
        for (const item of list) {
          const run = runs[runs.length - 1];
          const last = run?.[run.length - 1];
          if (run && last && continues(origin, last, item)) {
            run.push(item);
          } else {
            runs.push([item]);
          }
        }
        extra += runs.length - 1;
        split += runs.length > 1 ? 1 : 0;
        const parts: ComponentInstance[] = [];
        runs.forEach((run, k) => {
          const first = run[0];
          if (!first) {
            return;
          }
          const start = first.piece.start;
          const count = run.reduce((sum, r) => sum + r.piece.count, 0);
          const id = runs.length === 1 ? origin.id : pieceId(origin, start);
          const { position, rotation } = first.component;
          parts.push(
            runs.length === 1
              ? { ...origin, position, rotation }
              : {
                  ...first.component,
                  id,
                  designator: `${origin.designator}${suffix(k)}`,
                  params: { ...origin.params, pins: count },
                  pins: rowPins(origin, count),
                },
          );
          for (let j = 0; j < count; j++) {
            const pin = origin.pins[start + j];
            if (pin) {
              where.set(`${originId}\u0000${pin.id}`, { id, pinId: String(j + 1) });
            }
          }
        });
        built.set(originId, parts);
      }
      const out = order.flatMap((item) =>
        typeof item === 'string' ? (built.get(item) ?? []) : [item],
      );
      const mapped: PinGroups = groups.map((g) =>
        g.map((p) => {
          const moved = where.get(`${p.componentId}\u0000${p.pinId}`);
          return moved ? { componentId: moved.id, pinId: moved.pinId } : p;
        }),
      );
      return { components: out, groups: mapped, extra, split };
    },
  };
}
