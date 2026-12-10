import { resolvePins } from '../derive/pins';
import { gapPartner } from '../model/board';
import type { BoardDocument, ComponentInstance, Wire } from '../model/document';
import { type GridPos, holeLabel } from '../model/grid';

/*
 * Assembly order: turns a layout into a build instruction. Cuts first (the
 * board is still flat), then wire bridges, then parts from the lowest to the
 * highest, so every part can be pressed flat against the board. Solder blobs
 * come last: they often join the legs of parts that are soldered by then.
 */

export type AssemblyStep =
  | { readonly kind: 'cut'; readonly id: string; readonly holes: readonly string[] }
  | { readonly kind: 'wire'; readonly id: string; readonly holes: readonly string[] }
  | { readonly kind: 'blob'; readonly id: string; readonly holes: readonly string[] }
  | { readonly kind: 'component'; readonly id: string; readonly holes: readonly string[] };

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

/**
 * All build steps in a sensible order: cuts (row by row), copper-side
 * bridges, top-side wires, components by mounting height and designator,
 * then solder blobs (row by row).
 */
export function assemblySteps(doc: BoardDocument): AssemblyStep[] {
  const cuts = [...doc.cuts].sort((a, b) => compareHole(a.at, b.at));
  const wires = doc.wires.filter((w) => !w.blob).sort(compareWires);
  const blobs = doc.wires.filter((w) => w.blob).sort(compareWires);
  const components = [...doc.components].sort(compareComponents);
  return [
    ...cuts.map((c): AssemblyStep => {
      const holes = c.kind === 'hole' ? [c.at] : [c.at, gapPartner(doc.board, c.at)];
      return { kind: 'cut', id: c.id, holes: holes.map(holeLabel) };
    }),
    ...wires.map((w): AssemblyStep => {
      return { kind: 'wire', id: w.id, holes: [w.from, w.to].map(holeLabel) };
    }),
    ...components.map((c): AssemblyStep => {
      return { kind: 'component', id: c.id, holes: pinHoles(c).map(holeLabel) };
    }),
    ...blobs.map((w): AssemblyStep => {
      return { kind: 'blob', id: w.id, holes: [w.from, w.to].map(holeLabel) };
    }),
  ];
}
