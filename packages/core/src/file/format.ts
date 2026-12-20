import { BOARD_TYPES } from '../model/board';
import type {
  Board,
  BoardDocument,
  BoardType,
  ComponentInstance,
  Cut,
  StripDirection,
  Wire,
} from '../model/document';
import type {
  BodyShape,
  CustomFootprint,
  FootprintCategory,
  ParamValue,
  PinDef,
  ShapeColor,
  ShapeStyle,
} from '../model/footprint';
import { type GridPos, isAdjacent, ROTATIONS, type Rotation } from '../model/grid';
import type {
  ReferenceComponent,
  ReferenceNet,
  ReferenceNetlist,
  ReferenceNode,
} from '../model/reference';

export const FILE_FORMAT = 'boardsketch';
/**
 * Version history:
 * 1. Stripboard only (`board.stripDirection`).
 * 2. `board.type` for other copper patterns (perfboard, tripad, breadboard).
 * 3. Optional `document.footprints` (custom footprints). Older apps would drop
 *    them silently and lose the user's drawings, so they must refuse the file.
 * 4. Board type `busboard`. Older apps would report the file as invalid instead
 *    of asking for an update.
 */
export const FILE_VERSION = 4;
export const FILE_EXTENSION = '.boardsketch.json';

/** Largest board side accepted when loading. */
export const MAX_BOARD_SIZE = 500;
/** Coordinates may lie off the board (shown as conflicts), but within reason. */
const MAX_COORD = 10_000;

/**
 * Upper limits for loaded files, far above any real stripboard layout. They
 * keep crafted or damaged files (and share links) from freezing the app.
 */
export const FILE_LIMITS = {
  /** Characters of the whole JSON text. */
  text: 32_000_000,
  components: 5_000,
  pinsPerComponent: 256,
  wires: 20_000,
  cuts: 50_000,
  referenceComponents: 5_000,
  footprints: 500,
  shapesPerFootprint: 1_000,
  referenceNets: 20_000,
  nodesPerNet: 5_000,
} as const;

export interface FileMeta {
  readonly title?: string;
  /** ISO 8601 */
  readonly created: string;
  /** ISO 8601 */
  readonly modified: string;
  /** e.g. "BoardSketch 0.1.0" */
  readonly generator: string;
}

export interface BoardSketchFile {
  readonly format: typeof FILE_FORMAT;
  readonly version: typeof FILE_VERSION;
  readonly meta: FileMeta;
  readonly document: BoardDocument;
}

export function createFile(document: BoardDocument, meta: FileMeta): BoardSketchFile {
  return { format: FILE_FORMAT, version: FILE_VERSION, meta, document };
}

/** Pretty-printed JSON, so files stay readable and diff well. */
export function serializeFile(file: BoardSketchFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

// --- Loading ---------------------------------------------------------------

/** Why a file could not be loaded; translated in the app. */
export type FileError =
  | { readonly kind: 'invalid-json' }
  | { readonly kind: 'not-boardsketch' }
  | { readonly kind: 'newer-version'; readonly version: number }
  | { readonly kind: 'invalid'; readonly path: string }
  /** More text or items than `FILE_LIMITS` allows. */
  | { readonly kind: 'too-large' };

export type ParseResult =
  | { readonly ok: true; readonly file: BoardSketchFile }
  | { readonly ok: false; readonly error: FileError };

type Raw = Record<string, unknown>;

/**
 * Migrations from version n to n + 1, applied in order before validation.
 * Each one gets the raw object of version n and returns that of version n + 1.
 */
export type Migration = (raw: Raw) => Raw;
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // Version 1 only knew stripboard.
  1: (raw) => {
    const doc = raw.document;
    if (!isObject(doc) || !isObject(doc.board)) {
      return raw; // left for validation to reject
    }
    return { ...raw, document: { ...doc, board: { type: 'stripboard', ...doc.board } } };
  },
  // Version 3 only adds an optional field.
  2: (raw) => raw,
  // Version 4 only adds a board type.
  3: (raw) => raw,
};

class Invalid extends Error {
  constructor(readonly path: string) {
    super(`Invalid value at ${path}`);
  }
}

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class TooLarge extends Error {}

function obj(v: unknown, path: string): Raw {
  if (!isObject(v)) {
    throw new Invalid(path);
  }
  return v;
}

function arr(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) {
    throw new Invalid(path);
  }
  if (v.length > max) {
    throw new TooLarge();
  }
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string') {
    throw new Invalid(path);
  }
  return v;
}

function optStr(v: unknown, path: string): string | undefined {
  return v === undefined ? undefined : str(v, path);
}

function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new Invalid(path);
  }
  return v;
}

function pos(v: unknown, path: string): GridPos {
  const o = obj(v, path);
  return {
    col: int(o.col, `${path}.col`, -MAX_COORD, MAX_COORD),
    row: int(o.row, `${path}.row`, -MAX_COORD, MAX_COORD),
  };
}

function oneOf<T extends string | number>(v: unknown, options: readonly T[], path: string): T {
  const found = options.find((o) => o === v);
  if (found === undefined) {
    throw new Invalid(path);
  }
  return found;
}

/** Rejects empty and duplicate ids, which would break selection and undo. */
function uniqueId(v: unknown, path: string, seen: Set<string>): string {
  const id = str(v, path);
  if (id === '' || seen.has(id)) {
    throw new Invalid(path);
  }
  seen.add(id);
  return id;
}

/** An optional flag that is only stored when set: absent and `false` both mean off. */
function flag(v: unknown, path: string): boolean {
  if (v === undefined || v === false) {
    return false;
  }
  if (v === true) {
    return true;
  }
  throw new Invalid(path);
}

/** Spreads an optional string field only if present (exactOptionalPropertyTypes). */
function opt<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return (value === undefined ? {} : { [key]: value }) as Partial<Record<K, string>>;
}

function board(v: unknown): Board {
  const o = obj(v, 'document.board');
  return {
    cols: int(o.cols, 'document.board.cols', 1, MAX_BOARD_SIZE),
    rows: int(o.rows, 'document.board.rows', 1, MAX_BOARD_SIZE),
    type: oneOf<BoardType>(o.type, BOARD_TYPES, 'document.board.type'),
    stripDirection: oneOf<StripDirection>(
      o.stripDirection,
      ['horizontal', 'vertical'],
      'document.board.stripDirection',
    ),
  };
}

function pin(v: unknown, path: string, seen: Set<string>): PinDef {
  const o = obj(v, path);
  return {
    id: uniqueId(o.id, `${path}.id`, seen),
    ...opt('name', optStr(o.name, `${path}.name`)),
    offset: pos(o.offset, `${path}.offset`),
    ...opt('internal', optStr(o.internal, `${path}.internal`)),
  };
}

function params(v: unknown, path: string): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const [key, value] of Object.entries(obj(v, path))) {
    if (typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Invalid(`${path}.${key}`);
    }
    out[key] = value;
  }
  return out;
}

function component(v: unknown, path: string, ids: Set<string>): ComponentInstance {
  const o = obj(v, path);
  const pinIds = new Set<string>();
  const pins = arr(o.pins, `${path}.pins`, FILE_LIMITS.pinsPerComponent);
  return {
    id: uniqueId(o.id, `${path}.id`, ids),
    footprint: str(o.footprint, `${path}.footprint`),
    params: params(o.params ?? {}, `${path}.params`),
    pins: pins.map((p, i) => pin(p, `${path}.pins[${i}]`, pinIds)),
    position: pos(o.position, `${path}.position`),
    rotation: oneOf<Rotation>(o.rotation, ROTATIONS, `${path}.rotation`),
    designator: str(o.designator, `${path}.designator`),
    ...opt('value', optStr(o.value, `${path}.value`)),
    ...opt('part', optStr(o.part, `${path}.part`)),
    ...(flag(o.fixed, `${path}.fixed`) ? { fixed: true as const } : {}),
  };
}

function wire(v: unknown, path: string, ids: Set<string>): Wire {
  const o = obj(v, path);
  const w: Wire = {
    id: uniqueId(o.id, `${path}.id`, ids),
    from: pos(o.from, `${path}.from`),
    to: pos(o.to, `${path}.to`),
    side: oneOf(o.side, ['top', 'bottom'] as const, `${path}.side`),
    ...opt('color', optStr(o.color, `${path}.color`)),
  };
  if (!flag(o.blob, `${path}.blob`)) {
    return w;
  }
  // A solder blob joins two adjacent holes on the copper side.
  if (w.side !== 'bottom' || !isAdjacent(w.from, w.to)) {
    throw new Invalid(`${path}.blob`);
  }
  return { ...w, blob: true };
}

function cut(v: unknown, path: string, ids: Set<string>): Cut {
  const o = obj(v, path);
  return {
    id: uniqueId(o.id, `${path}.id`, ids),
    kind: oneOf(o.kind, ['hole', 'gap'] as const, `${path}.kind`),
    at: pos(o.at, `${path}.at`),
  };
}

/** Body coordinates: fractions allowed, within reason. */
const MAX_SHAPE_COORD = 1_000;

function num(v: unknown, path: string, min = -MAX_SHAPE_COORD): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > MAX_SHAPE_COORD) {
    throw new Invalid(path);
  }
  return v;
}

const SHAPE_STYLES: readonly ShapeStyle[] = ['body', 'mark', 'outline'];
const SHAPE_COLOR_SET: Record<ShapeColor, true> = {
  silver: true,
  gold: true,
  black: true,
  brown: true,
  red: true,
  orange: true,
  yellow: true,
  green: true,
  blue: true,
  violet: true,
  grey: true,
  white: true,
  beige: true,
  lightblue: true,
};
const SHAPE_COLORS = Object.keys(SHAPE_COLOR_SET) as ShapeColor[];
const CATEGORIES: readonly FootprintCategory[] = [
  'passive',
  'semiconductor',
  'ic',
  'connector',
  'electromechanical',
  'module',
];

/** Style and colour of a closed shape, only where set. */
function paint(o: Raw, path: string): { style?: ShapeStyle; color?: ShapeColor } {
  return {
    ...(o.style === undefined ? {} : { style: oneOf(o.style, SHAPE_STYLES, `${path}.style`) }),
    ...(o.color === undefined ? {} : { color: oneOf(o.color, SHAPE_COLORS, `${path}.color`) }),
  };
}

function bodyShape(v: unknown, path: string): BodyShape {
  const o = obj(v, path);
  switch (oneOf(o.kind, ['rect', 'circle', 'line', 'text'] as const, `${path}.kind`)) {
    case 'rect':
      return {
        kind: 'rect',
        x: num(o.x, `${path}.x`),
        y: num(o.y, `${path}.y`),
        w: num(o.w, `${path}.w`, 0),
        h: num(o.h, `${path}.h`, 0),
        ...(o.r === undefined ? {} : { r: num(o.r, `${path}.r`, 0) }),
        ...paint(o, path),
      };
    case 'circle':
      return {
        kind: 'circle',
        cx: num(o.cx, `${path}.cx`),
        cy: num(o.cy, `${path}.cy`),
        r: num(o.r, `${path}.r`, 0),
        ...paint(o, path),
      };
    case 'line':
      return {
        kind: 'line',
        x1: num(o.x1, `${path}.x1`),
        y1: num(o.y1, `${path}.y1`),
        x2: num(o.x2, `${path}.x2`),
        y2: num(o.y2, `${path}.y2`),
      };
    case 'text':
      return {
        kind: 'text',
        x: num(o.x, `${path}.x`),
        y: num(o.y, `${path}.y`),
        text: str(o.text, `${path}.text`),
      };
  }
}

function customFootprint(v: unknown, path: string, ids: Set<string>): CustomFootprint {
  const o = obj(v, path);
  const id = uniqueId(o.id, `${path}.id`, ids);
  if (!id.startsWith('custom:')) {
    throw new Invalid(`${path}.id`);
  }
  const pinIds = new Set<string>();
  const pins = arr(o.pins, `${path}.pins`, FILE_LIMITS.pinsPerComponent);
  const body = arr(o.body, `${path}.body`, FILE_LIMITS.shapesPerFootprint);
  return {
    id,
    name: str(o.name, `${path}.name`),
    category: oneOf(o.category, CATEGORIES, `${path}.category`),
    designatorPrefix: str(o.designatorPrefix, `${path}.designatorPrefix`),
    pins: pins.map((p, i) => pin(p, `${path}.pins[${i}]`, pinIds)),
    body: body.map((b, i) => bodyShape(b, `${path}.body[${i}]`)),
  };
}

/** Custom footprints of a document or fragment; `undefined` if there are none. */
function customFootprints(v: unknown, path: string): CustomFootprint[] | undefined {
  if (v === undefined) {
    return undefined;
  }
  const ids = new Set<string>();
  const list = arr(v, path, FILE_LIMITS.footprints).map((f, i) =>
    customFootprint(f, `${path}[${i}]`, ids),
  );
  return list.length > 0 ? list : undefined;
}

/** Spreads `footprints` only when there are any. */
const withFootprints = (list: CustomFootprint[] | undefined) => (list ? { footprints: list } : {});

function referenceNetlist(v: unknown): ReferenceNetlist {
  const path = 'document.reference';
  const o = obj(v, path);
  const refs = arr(o.components, `${path}.components`, FILE_LIMITS.referenceComponents);
  const components = refs.map((c, i): ReferenceComponent => {
    const p = `${path}.components[${i}]`;
    const r = obj(c, p);
    return {
      ref: str(r.ref, `${p}.ref`),
      ...opt('id', optStr(r.id, `${p}.id`)),
      ...opt('value', optStr(r.value, `${p}.value`)),
      ...opt('footprint', optStr(r.footprint, `${p}.footprint`)),
    };
  });
  const nets = arr(o.nets, `${path}.nets`, FILE_LIMITS.referenceNets).map((n, i): ReferenceNet => {
    const p = `${path}.nets[${i}]`;
    const r = obj(n, p);
    const nodes = arr(r.nodes, `${p}.nodes`, FILE_LIMITS.nodesPerNet);
    return {
      name: str(r.name, `${p}.name`),
      nodes: nodes.map((x, j): ReferenceNode => {
        const q = `${p}.nodes[${j}]`;
        const node = obj(x, q);
        return {
          ref: str(node.ref, `${q}.ref`),
          pin: str(node.pin, `${q}.pin`),
          ...opt('pinfunction', optStr(node.pinfunction, `${q}.pinfunction`)),
        };
      }),
    };
  });
  return {
    ...opt('source', optStr(o.source, `${path}.source`)),
    ...opt('capturedAt', optStr(o.capturedAt, `${path}.capturedAt`)),
    components,
    nets,
  };
}

/** Validates a document and rebuilds it with known fields only. */
export function validateDocument(v: unknown): BoardDocument {
  const o = obj(v, 'document');
  const validBoard = board(o.board);
  return {
    board: validBoard,
    ...items(o, 'document'),
    ...(o.reference === undefined ? {} : { reference: referenceNetlist(o.reference) }),
  };
}

/** The items of a document, without board and reference. */
export type DocumentItems = Pick<BoardDocument, 'components' | 'wires' | 'cuts' | 'footprints'>;

function items(o: Raw, path: string): DocumentItems {
  const ids = new Set<string>();
  const components = arr(o.components, `${path}.components`, FILE_LIMITS.components);
  const wires = arr(o.wires, `${path}.wires`, FILE_LIMITS.wires);
  const cuts = arr(o.cuts, `${path}.cuts`, FILE_LIMITS.cuts);
  return {
    components: components.map((c, i) => component(c, `${path}.components[${i}]`, ids)),
    wires: wires.map((w, i) => wire(w, `${path}.wires[${i}]`, ids)),
    cuts: cuts.map((c, i) => cut(c, `${path}.cuts[${i}]`, ids)),
    ...withFootprints(customFootprints(o.footprints, `${path}.footprints`)),
  };
}

/**
 * Validates components, wires and cuts outside a document (e.g. from the
 * clipboard) like those of a file: unique ids, known fields, limits.
 * Throws on invalid input.
 */
export function validateItems(v: unknown): DocumentItems {
  return items(obj(v, 'items'), 'items');
}

/** Metadata is informational: missing or broken fields never make a file unloadable. */
function meta(v: unknown): FileMeta {
  const o = isObject(v) ? v : {};
  const text = (x: unknown) => (typeof x === 'string' ? x : '');
  return {
    ...opt('title', typeof o.title === 'string' ? o.title : undefined),
    created: text(o.created),
    modified: text(o.modified),
    generator: text(o.generator),
  };
}

/**
 * Parses and validates a BoardSketch file. Older versions are migrated,
 * newer versions are rejected, unknown fields are dropped.
 */
export function parseFile(text: string, migrations = MIGRATIONS): ParseResult {
  if (text.length > FILE_LIMITS.text) {
    return { ok: false, error: { kind: 'too-large' } };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: { kind: 'invalid-json' } };
  }
  if (!isObject(raw) || raw.format !== FILE_FORMAT) {
    return { ok: false, error: { kind: 'not-boardsketch' } };
  }
  const { version } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: { kind: 'invalid', path: 'version' } };
  }
  if (version > FILE_VERSION) {
    return { ok: false, error: { kind: 'newer-version', version } };
  }
  try {
    let current = raw;
    for (let v = version; v < FILE_VERSION; v++) {
      const migrate = migrations[v];
      if (!migrate) {
        return { ok: false, error: { kind: 'invalid', path: 'version' } };
      }
      current = migrate(current);
    }
    return { ok: true, file: createFile(validateDocument(current.document), meta(current.meta)) };
  } catch (e) {
    if (e instanceof Invalid) {
      return { ok: false, error: { kind: 'invalid', path: e.path } };
    }
    if (e instanceof TooLarge) {
      return { ok: false, error: { kind: 'too-large' } };
    }
    throw e;
  }
}

// --- Footprint files ---------------------------------------------------------

/** A single custom footprint as a file, to reuse it in other projects. */
export const FOOTPRINT_FILE_FORMAT = 'boardsketch-footprint';
export const FOOTPRINT_FILE_VERSION = 1;
export const FOOTPRINT_FILE_EXTENSION = '.footprint.json';

export function serializeFootprint(footprint: CustomFootprint): string {
  const file = { format: FOOTPRINT_FILE_FORMAT, version: FOOTPRINT_FILE_VERSION, footprint };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Reads a footprint file; `null` if it is not a valid one. */
export function parseFootprint(text: string): CustomFootprint | null {
  if (text.length > 1_000_000) {
    return null;
  }
  try {
    const raw = JSON.parse(text) as unknown;
    if (
      !isObject(raw) ||
      raw.format !== FOOTPRINT_FILE_FORMAT ||
      raw.version !== FOOTPRINT_FILE_VERSION
    ) {
      return null;
    }
    return customFootprint(raw.footprint, 'footprint', new Set());
  } catch {
    return null;
  }
}
