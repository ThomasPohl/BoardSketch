import { resolvePins } from '../derive/pins';
import { gapPartner } from '../model/board';
import type { BoardDocument, ComponentInstance, Side, Wire } from '../model/document';
import { type GridPos, holeKey, holeLabel } from '../model/grid';

/*
 * Assembly order: turns a layout into a build instruction. The copper side
 * comes first while the board is still flat: cuts, copper-side bridges and
 * solder blobs on free holes. Then the component side: top-side wires and
 * parts from the lowest to the highest, so every part can be pressed flat
 * against the board. Solder blobs on holes that take a leg or a wire end come
 * last: solder in a hole would block the leg, and the blob is made while
 * soldering that leg anyway.
 *
 * Every step names the side of the board it is done on. Where the side
 * changes, a `flip` step tells the builder to turn the board over.
 */

interface StepBase {
  readonly id: string;
  readonly holes: readonly string[];
  /** Side of the board facing the builder during this step. */
  readonly side: Side;
}

export type AssemblyStep =
  | (StepBase & { readonly kind: 'cut' })
  | (StepBase & { readonly kind: 'wire' })
  | (StepBase & { readonly kind: 'blob' })
  | (StepBase & { readonly kind: 'component' })
  /** Turn the board over; `side` is the side facing up afterwards. */
  | (StepBase & { readonly kind: 'flip' });

/** Stable key of a step, e.g. for remembering which steps are done. */
export const stepKey = (s: AssemblyStep) => `${s.kind}:${s.id}`;

/** Mounting height rank of a footprint; lower ranks are fitted first. */
const HEIGHT_RANK: Readonly<Record<string, number>> = {
  'resistor-axial': 1,
  ntc: 1,
  'diode-axial': 2,
  'inductor-axial': 2,
  dip: 3,
  'capacitor-ceramic': 4,
  'crystal-hc49': 5,
  'push-button': 5,
  led: 5,
  to92: 5,
  trimmer: 6,
  to126: 6,
  to220: 6,
  'capacitor-electrolytic': 7,
  'inductor-radial': 7,
  potentiometer: 8,
  'pin-header': 8,
  'terminal-block': 8,
  // Modules go on last: they cover the parts underneath.
  'arduino-nano': 10,
  'esp32-devkit': 10,
};
const UNKNOWN_RANK = 9;

export const heightRank = (footprint: string) => HEIGHT_RANK[footprint] ?? UNKNOWN_RANK;

const compareText = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const compareHole = (a: GridPos, b: GridPos) => a.row - b.row || a.col - b.col;
const topLeft = (ps: readonly GridPos[]) => [...ps].sort(compareHole)[0] ?? { col: 0, row: 0 };

/** Copper-side bridges first (the board is still flat), then top-side wires, row by row. */
function compareWires(a: Wire, b: Wire): number {
  const side = (w: Wire) => (w.side === 'bottom' ? 0 : 1);
  return side(a) - side(b) || compareHole(topLeft([a.from, a.to]), topLeft([b.from, b.to]));
}

/** Low parts first, then by designator (R2 before R10). */
function compareComponents(a: ComponentInstance, b: ComponentInstance): number {
  const rank = heightRank(a.footprint) - heightRank(b.footprint);
  return rank || compareText(a.designator, b.designator);
}

/** Holes of a component's pins, pin 1 first. */
const pinHoles = (c: ComponentInstance) => resolvePins(c).map((p) => p.pos);

/** Step for a wire, bridge or solder blob. */
function wireStep(w: Wire, kind: 'wire' | 'blob', side: Side): AssemblyStep {
  return { kind, id: w.id, holes: [w.from, w.to].map(holeLabel), side };
}

/** Holes that take a component leg or the end of a top-side wire. */
function occupiedHoles(doc: BoardDocument): Set<string> {
  const holes = new Set<string>();
  for (const c of doc.components) {
    for (const h of pinHoles(c)) {
      holes.add(holeKey(h));
    }
  }
  for (const w of doc.wires) {
    if (w.side === 'top' && !w.blob) {
      holes.add(holeKey(w.from));
      holes.add(holeKey(w.to));
    }
  }
  return holes;
}

/** Inserts a `flip` step wherever the side changes. Flip ids count up: `1`, `2`, … */
function withFlips(steps: readonly AssemblyStep[]): AssemblyStep[] {
  const result: AssemblyStep[] = [];
  let flips = 0;
  for (const step of steps) {
    const previous = result[result.length - 1];
    if (previous && previous.side !== step.side) {
      flips += 1;
      result.push({ kind: 'flip', id: String(flips), holes: [], side: step.side });
    }
    result.push(step);
  }
  return result;
}

/**
 * All build steps in a sensible order. Copper side: cuts (row by row),
 * copper-side bridges, solder blobs on free holes. Component side: top-side
 * wires, components by mounting height and designator. Copper side again:
 * the remaining solder blobs. `flip` steps mark each change of side.
 */
export function assemblySteps(doc: BoardDocument): AssemblyStep[] {
  const cuts = [...doc.cuts].sort((a, b) => compareHole(a.at, b.at));
  const allWires = doc.wires.filter((w) => !w.blob).sort(compareWires);
  const bridges = allWires.filter((w) => w.side === 'bottom');
  const wires = allWires.filter((w) => w.side !== 'bottom');
  const occupied = occupiedHoles(doc);
  const isFree = (w: Wire) => !occupied.has(holeKey(w.from)) && !occupied.has(holeKey(w.to));
  const blobs = doc.wires.filter((w) => w.blob).sort(compareWires);
  const components = [...doc.components].sort(compareComponents);
  return withFlips([
    ...cuts.map((c): AssemblyStep => {
      const holes = c.kind === 'hole' ? [c.at] : [c.at, gapPartner(doc.board, c.at)];
      return { kind: 'cut', id: c.id, holes: holes.map(holeLabel), side: 'bottom' };
    }),
    ...bridges.map((w) => wireStep(w, 'wire', 'bottom')),
    ...blobs.filter(isFree).map((w) => wireStep(w, 'blob', 'bottom')),
    ...wires.map((w) => wireStep(w, 'wire', 'top')),
    ...components.map((c): AssemblyStep => {
      return { kind: 'component', id: c.id, holes: pinHoles(c).map(holeLabel), side: 'top' };
    }),
    ...blobs.filter((w) => !isFree(w)).map((w) => wireStep(w, 'blob', 'bottom')),
  ]);
}
