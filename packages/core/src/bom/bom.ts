import { parseResistance } from '../library/resistor-code';
import type { BoardDocument, BoardType } from '../model/document';
import type {
  FootprintCategory,
  FootprintDef,
  FootprintLibrary,
  ParamValue,
} from '../model/footprint';
import { GRID_PITCH_MM } from '../model/grid';

/*
 * Bill of materials as a shopping list.
 *
 * Pure and text-free like the rest of `core`: lines carry footprint ids,
 * parameter keys and user values; the app translates and formats them.
 */

/** One purchasable item: equal parts merged, with the designators that use it. */
export interface BomLine {
  /** `FootprintDef.id`, or `dip-socket` for an IC socket. */
  readonly footprint: string;
  readonly category: FootprintCategory | undefined;
  /** Value as first entered (trimmed); empty if none was entered. */
  readonly value: string;
  /** Parameters that matter when buying (see `ParamDef.purchase`), in definition order. */
  readonly params: readonly { readonly key: string; readonly value: ParamValue }[];
  /** Natural order: R1, R2, R10. */
  readonly designators: readonly string[];
  readonly quantity: number;
}

export interface WireNeed {
  readonly count: number;
  /** Total length including about 5 mm per end for bending and soldering. */
  readonly lengthMm: number;
}

export interface Bom {
  readonly lines: readonly BomLine[];
  /** Board size in holes and millimetres (outer hole distance plus one pitch). */
  readonly board: {
    readonly type: BoardType;
    readonly cols: number;
    readonly rows: number;
    readonly widthMm: number;
    readonly heightMm: number;
  };
  /** Insulated jumper wire on the component side. */
  readonly topWires: WireNeed;
  /** Bare (tinned) wire for bridges on the copper side; solder blobs need no wire. */
  readonly bottomWires: WireNeed;
  /** Designators of parts without a value (cannot be bought like this). */
  readonly missingValues: readonly string[];
}

export interface BomOptions {
  /** Add one IC socket per DIP IC. */
  readonly icSockets?: boolean;
}

export const DIP_SOCKET = 'dip-socket';

/** Whether a footprint fits a DIP IC socket: dual in-line ICs, not modules (they use headers). */
export const takesIcSocket = (def: FootprintDef | undefined): boolean =>
  def?.dualInline === true && def.category === 'ic';

const CATEGORY_ORDER: readonly FootprintCategory[] = [
  'passive',
  'semiconductor',
  'ic',
  'connector',
  'electromechanical',
  'module',
];
const WIRE_END_MM = 5;

const natural = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Merges values that mean the same resistance (4k7 = 4.7k = 4700). */
function valueKey(def: FootprintDef | undefined, value: string): string {
  if (def?.valueKind === 'resistance') {
    const ohms = parseResistance(value);
    if (ohms !== null) {
      return `Ω${ohms}`;
    }
  }
  return value.toLowerCase();
}

function wireNeed(doc: BoardDocument, side: 'top' | 'bottom'): WireNeed {
  const wires = doc.wires.filter((w) => w.side === side && !w.blob);
  const lengthMm = wires.reduce((sum, w) => {
    const holes = Math.hypot(w.to.col - w.from.col, w.to.row - w.from.row);
    return sum + holes * GRID_PITCH_MM + 2 * WIRE_END_MM;
  }, 0);
  return { count: wires.length, lengthMm: Math.round(lengthMm) };
}

/**
 * Groups the parts of a document into a shopping list. Parts with the same
 * footprint, value and purchase-relevant parameters become one line.
 * Unknown footprints are listed with all their parameters.
 */
export function buildBom(
  doc: BoardDocument,
  library: FootprintLibrary,
  options: BomOptions = {},
): Bom {
  const groups = new Map<
    string,
    { line: Omit<BomLine, 'designators' | 'quantity'>; designators: string[] }
  >();
  const add = (
    key: string,
    line: Omit<BomLine, 'designators' | 'quantity'>,
    designator: string,
  ) => {
    const group = groups.get(key) ?? { line, designators: [] };
    group.designators.push(designator);
    groups.set(key, group);
  };

  for (const c of doc.components) {
    const def = library.get(c.footprint);
    const value = c.value?.trim() ?? '';
    const params = def
      ? def.params
          .filter((p) => p.purchase !== false)
          .map((p) => ({ key: p.key, value: c.params[p.key] ?? p.default }))
      : Object.entries(c.params).map(([key, v]) => ({ key, value: v }));
    const paramKey = params.map((p) => `${p.key}=${p.value}`).join('&');
    add(
      `${c.footprint}|${valueKey(def, value)}|${paramKey}`,
      { footprint: c.footprint, category: def?.category, value, params },
      c.designator,
    );
    if (options.icSockets && takesIcSocket(def)) {
      const socketParams = params.filter((p) => p.key === 'pins' || p.key === 'rowSpacing');
      add(
        `${DIP_SOCKET}|${socketParams.map((p) => `${p.key}=${p.value}`).join('&')}`,
        { footprint: DIP_SOCKET, category: 'ic', value: '', params: socketParams },
        c.designator,
      );
    }
  }

  const rank = (l: BomLine) => {
    const i = l.category ? CATEGORY_ORDER.indexOf(l.category) : -1;
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  const ohms = (l: BomLine) => parseResistance(l.value) ?? Number.POSITIVE_INFINITY;
  const lines: BomLine[] = [...groups.values()]
    .map(({ line, designators }) => ({
      ...line,
      designators: designators.sort(natural),
      quantity: designators.length,
    }))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        natural(a.footprint, b.footprint) ||
        ohms(a) - ohms(b) ||
        natural(a.value, b.value) ||
        natural(a.designators[0] ?? '', b.designators[0] ?? ''),
    );

  const { type, cols, rows } = doc.board;
  return {
    lines,
    board: { type, cols, rows, widthMm: cols * GRID_PITCH_MM, heightMm: rows * GRID_PITCH_MM },
    topWires: wireNeed(doc, 'top'),
    bottomWires: wireNeed(doc, 'bottom'),
    missingValues: doc.components
      .filter((c) => !c.value?.trim() && library.get(c.footprint)?.needsValue !== false)
      .map((c) => c.designator)
      .sort(natural),
  };
}

/** Columns of the CSV export; the header row is translated by the caller. */
export interface BomCsvRow {
  readonly quantity: number;
  readonly part: string;
  readonly value: string;
  readonly details: string;
  readonly designators: string;
}

/**
 * CSV text with a header row. `;` is the default separator because
 * spreadsheet programs in comma-decimal locales (e.g. German Excel) expect it.
 */
export function toCsv(
  header: readonly string[],
  rows: readonly BomCsvRow[],
  separator: ',' | ';' = ';',
): string {
  const cell = (v: string | number) => {
    // Keep spreadsheets from running values such as "=1+1" as formulas.
    const s = typeof v === 'string' && /^[=+@\t]/.test(v) ? `'${v}` : String(v);
    const quote = s.includes(separator) || /["\n\r]/.test(s) || s.trim() !== s;
    return quote ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [
    header.map(cell),
    ...rows.map((r) => [r.quantity, r.part, r.value, r.details, r.designators].map(cell)),
  ];
  return `${lines.map((l) => l.join(separator)).join('\r\n')}\r\n`;
}
