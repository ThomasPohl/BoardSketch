import { builtinLibrary } from '../library/builtin';
import {
  type BoxSide,
  type FixedSymbolId,
  type PartPin,
  type ResolvedPart,
  resolvePart,
} from '../library/parts';
import type { ComponentInstance } from '../model/document';
import type { Point } from '../model/geometry';

/*
 * Schematic symbols in schematic units (1 unit = one routing grid step).
 * Pin tips always lie on integer coordinates so that wires can be routed on
 * the grid. Symbols follow IEC 60617 (rectangular resistor).
 */

/** Direction in which a wire leaves a pin. */
export type Dir = 'left' | 'right' | 'up' | 'down';

export type SchematicShape =
  | {
      readonly kind: 'line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly fill?: boolean;
    }
  | { readonly kind: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }
  | {
      readonly kind: 'poly';
      readonly points: readonly Point[];
      readonly closed: boolean;
      readonly fill?: boolean;
    }
  /** Language-neutral text only (pin names, "+"); `y` is the vertical centre. */
  | {
      readonly kind: 'text';
      readonly x: number;
      readonly y: number;
      readonly text: string;
      readonly anchor: 'start' | 'middle' | 'end';
      readonly small?: boolean;
    };

export interface SymbolPin {
  /** Footprint pin id of the component. */
  readonly id: string;
  /** Tip of the pin, where wires attach. */
  readonly at: Point;
  readonly dir: Dir;
}

export interface SymbolDef {
  /** Fixed symbol id, `box` or `generic`. */
  readonly id: string;
  readonly pins: readonly SymbolPin[];
  readonly shapes: readonly SchematicShape[];
  /** Whether the symbol may be rotated to follow the part on the board (two-lead parts). */
  readonly rotatable: boolean;
}

const pt = (x: number, y: number): Point => ({ x, y });
const line = (x1: number, y1: number, x2: number, y2: number): SchematicShape => ({
  kind: 'line',
  x1,
  y1,
  x2,
  y2,
});
const poly = (points: [number, number][], fill = true): SchematicShape => ({
  kind: 'poly',
  points: points.map(([x, y]) => pt(x, y)),
  closed: true,
  fill,
});

interface FixedSymbol {
  /** Symbol pin name → tip and direction. */
  readonly pins: Readonly<Record<string, { at: Point; dir: Dir }>>;
  readonly shapes: readonly SchematicShape[];
  readonly rotatable: boolean;
}

const twoLead = (a: string, b: string) => ({
  [a]: { at: pt(0, 0), dir: 'up' as const },
  [b]: { at: pt(0, 4), dir: 'down' as const },
});

const resistorShapes: SchematicShape[] = [
  line(0, 0, 0, 1),
  { kind: 'rect', x: -0.5, y: 1, w: 1, h: 2 },
  line(0, 3, 0, 4),
];

/** Four half-circle windings from y = 1 to y = 3, as an open polyline. */
const windings: SchematicShape = {
  kind: 'poly',
  points: [0, 1, 2, 3].flatMap((k) =>
    [-90, -60, -30, 0, 30, 60, 90].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return pt(0.25 * Math.cos(a), 1.25 + 0.5 * k + 0.25 * Math.sin(a));
    }),
  ),
  closed: false,
  fill: false,
};

const diodeShapes: SchematicShape[] = [
  line(0, 0, 0, 1.3),
  poly(
    [
      [-0.8, 1.3],
      [0.8, 1.3],
      [0, 2.7],
    ],
    false,
  ),
  line(-0.8, 2.7, 0.8, 2.7),
  line(0, 2.7, 0, 4),
];

/** Light arrow pointing up-right, starting at (x, y). */
const lightArrow = (x: number, y: number): SchematicShape[] => [
  line(x, y, x + 0.8, y - 0.8),
  poly([
    [x + 0.95, y - 0.95],
    [x + 0.45, y - 0.8],
    [x + 0.8, y - 0.45],
  ]),
];

const transistorFrame: SchematicShape[] = [
  { kind: 'circle', cx: 0.4, cy: 0, r: 1.9 },
  line(-3, 0, -0.6, 0),
  line(-0.6, -1.1, -0.6, 1.1),
];

const mosFrame: SchematicShape[] = [
  { kind: 'circle', cx: 0.4, cy: 0, r: 1.9 },
  line(-3, 0, -1, 0),
  line(-1, -1.1, -1, 1.1),
  line(-0.5, -1.2, -0.5, -0.6),
  line(-0.5, -0.3, -0.5, 0.3),
  line(-0.5, 0.6, -0.5, 1.2),
  line(-0.5, -0.9, 1, -0.9),
  line(1, -0.9, 1, -3),
  line(-0.5, 0.9, 1, 0.9),
  line(1, 0.9, 1, 3),
  line(-0.5, 0, 1, 0),
];

const threeLead = (left: string, top: string, bottom: string) => ({
  [left]: { at: pt(-3, 0), dir: 'left' as const },
  [top]: { at: pt(1, -3), dir: 'up' as const },
  [bottom]: { at: pt(1, 3), dir: 'down' as const },
});

const FIXED: Readonly<Record<FixedSymbolId, FixedSymbol>> = {
  resistor: { pins: twoLead('1', '2'), shapes: resistorShapes, rotatable: true },
  thermistor: {
    pins: twoLead('1', '2'),
    shapes: [
      ...resistorShapes,
      line(-1.4, 3.3, -1, 3.3),
      line(-1, 3.3, 1, 0.7),
      { kind: 'text', x: 0.8, y: 3.2, text: '-ϑ', anchor: 'start', small: true },
    ],
    rotatable: true,
  },
  potentiometer: {
    pins: { ...twoLead('1', '3'), '2': { at: pt(2, 2), dir: 'right' } },
    shapes: [
      ...resistorShapes,
      line(2, 2, 1.1, 2),
      poly([
        [0.55, 2],
        [1.15, 1.7],
        [1.15, 2.3],
      ]),
    ],
    rotatable: true,
  },
  capacitor: {
    pins: twoLead('1', '2'),
    shapes: [line(0, 0, 0, 1.7), line(-1, 1.7, 1, 1.7), line(-1, 2.3, 1, 2.3), line(0, 2.3, 0, 4)],
    rotatable: true,
  },
  'capacitor-polarized': {
    pins: twoLead('+', '-'),
    shapes: [
      line(0, 0, 0, 1.5),
      { kind: 'rect', x: -1, y: 1.5, w: 2, h: 0.35 },
      { kind: 'rect', x: -1, y: 2.15, w: 2, h: 0.35, fill: true },
      line(0, 2.5, 0, 4),
      { kind: 'text', x: -0.7, y: 0.8, text: '+', anchor: 'middle', small: true },
    ],
    rotatable: true,
  },
  inductor: {
    pins: twoLead('1', '2'),
    shapes: [line(0, 0, 0, 1), windings, line(0, 3, 0, 4)],
    rotatable: true,
  },
  crystal: {
    pins: twoLead('1', '2'),
    shapes: [
      line(0, 0, 0, 1.4),
      line(-0.8, 1.4, 0.8, 1.4),
      { kind: 'rect', x: -0.55, y: 1.65, w: 1.1, h: 0.7 },
      line(-0.8, 2.6, 0.8, 2.6),
      line(0, 2.6, 0, 4),
    ],
    rotatable: true,
  },
  diode: { pins: twoLead('A', 'K'), shapes: diodeShapes, rotatable: true },
  led: {
    pins: twoLead('A', 'K'),
    shapes: [...diodeShapes, ...lightArrow(1, 2.1), ...lightArrow(1, 2.9)],
    rotatable: true,
  },
  npn: {
    pins: threeLead('B', 'C', 'E'),
    shapes: [
      ...transistorFrame,
      line(-0.6, -0.5, 1, -1.5),
      line(1, -1.5, 1, -3),
      line(-0.6, 0.5, 1, 1.5),
      line(1, 1.5, 1, 3),
      poly([
        [0.9, 1.44],
        [0.26, 1.33],
        [0.52, 0.91],
      ]),
    ],
    rotatable: false,
  },
  pnp: {
    pins: threeLead('B', 'E', 'C'),
    shapes: [
      ...transistorFrame,
      line(-0.6, -0.5, 1, -1.5),
      line(1, -1.5, 1, -3),
      line(-0.6, 0.5, 1, 1.5),
      line(1, 1.5, 1, 3),
      poly([
        [-0.04, -0.85],
        [0.6, -0.96],
        [0.34, -1.38],
      ]),
    ],
    rotatable: false,
  },
  nmos: {
    pins: threeLead('G', 'D', 'S'),
    shapes: [
      ...mosFrame,
      poly([
        [-0.4, 0],
        [0.2, -0.25],
        [0.2, 0.25],
      ]),
    ],
    rotatable: false,
  },
  pmos: {
    pins: threeLead('G', 'S', 'D'),
    shapes: [
      ...mosFrame,
      poly([
        [0.6, 0],
        [0, -0.25],
        [0, 0.25],
      ]),
    ],
    rotatable: false,
  },
};

/** Footprints drawn as connectors (all pins on one side). */
const isConnector = (component: ComponentInstance) =>
  builtinLibrary.get(component.footprint)?.connector === true;

/** Rough text width in schematic units (font size ≈ 1 unit). */
export function textWidth(text: string, small = false): number {
  return text.length * (small ? 0.55 : 0.62);
}

const evenCeil = (n: number) => 2 * Math.ceil(n / 2);

interface BoxPin {
  readonly id: string;
  readonly name: string;
  readonly side: BoxSide;
}

/**
 * Rectangle with pins on its sides. Left and right pins run top to bottom,
 * top and bottom pins left to right, 2 units apart; leads are 2 units long.
 */
export function boxSymbol(
  id: string,
  pins: readonly BoxPin[],
  opts: { numbers: boolean },
): SymbolDef {
  const side = (s: BoxSide) => pins.filter((p) => p.side === s);
  const left = side('left');
  const right = side('right');
  const top = side('top');
  const bottom = side('bottom');
  const maxLen = (list: readonly BoxPin[]) => Math.max(0, ...list.map((p) => textWidth(p.name)));
  const rows = Math.max(1, left.length, right.length);
  const across = Math.max(top.length, bottom.length);
  const w = Math.max(
    4,
    evenCeil(maxLen(left) + maxLen(right) + 1.6),
    evenCeil(2 * across + 2),
    evenCeil(Math.max(maxLen(top), maxLen(bottom)) + 1),
  );
  const h = 2 * rows + 2 + (top.length > 0 ? 2 : 0) + (bottom.length > 0 ? 2 : 0);
  const y0 = top.length > 0 ? 2 : 0;

  const shapes: SchematicShape[] = [{ kind: 'rect', x: 0, y: 0, w, h }];
  const out: SymbolPin[] = [];
  const number = (x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end') => {
    if (opts.numbers) {
      shapes.push({ kind: 'text', x, y, text, anchor, small: true });
    }
  };
  left.forEach((p, i) => {
    const y = y0 + 2 + 2 * i;
    out.push({ id: p.id, at: pt(-2, y), dir: 'left' });
    shapes.push(line(-2, y, 0, y), { kind: 'text', x: 0.4, y, text: p.name, anchor: 'start' });
    number(-1, y - 0.5, p.id, 'middle');
  });
  right.forEach((p, i) => {
    const y = y0 + 2 + 2 * i;
    out.push({ id: p.id, at: pt(w + 2, y), dir: 'right' });
    shapes.push(line(w, y, w + 2, y), { kind: 'text', x: w - 0.4, y, text: p.name, anchor: 'end' });
    number(w + 1, y - 0.5, p.id, 'middle');
  });
  const across0 = (n: number) => w / 2 - (n - 1);
  top.forEach((p, i) => {
    const x = across0(top.length) + 2 * i;
    out.push({ id: p.id, at: pt(x, -2), dir: 'up' });
    shapes.push(line(x, -2, x, 0), { kind: 'text', x, y: 0.9, text: p.name, anchor: 'middle' });
    number(x + 0.3, -1.2, p.id, 'start');
  });
  bottom.forEach((p, i) => {
    const x = across0(bottom.length) + 2 * i;
    out.push({ id: p.id, at: pt(x, h + 2), dir: 'down' });
    shapes.push(line(x, h, x, h + 2), {
      kind: 'text',
      x,
      y: h - 0.9,
      text: p.name,
      anchor: 'middle',
    });
    number(x + 0.3, h + 1.2, p.id, 'start');
  });
  return { id, pins: out, shapes, rotatable: false };
}

function fixedSymbol(
  id: FixedSymbolId,
  nameOfPin: (pinId: string) => string,
  pinIds: readonly string[],
): SymbolDef | undefined {
  const def = FIXED[id];
  const pins: SymbolPin[] = [];
  for (const pinId of pinIds) {
    const geo = def.pins[nameOfPin(pinId)];
    if (!geo) {
      return undefined;
    }
    pins.push({ id: pinId, ...geo });
  }
  if (pins.length !== Object.keys(def.pins).length) {
    return undefined;
  }
  return { id, pins, shapes: def.shapes, rotatable: def.rotatable };
}

/** Generic box: pins split between left and right like a DIP, labelled with their ids. */
function genericSymbol(component: ComponentInstance): SymbolDef {
  const ids = component.pins.map((p) => p.id);
  const connector = isConnector(component);
  const half = connector ? ids.length : Math.ceil(ids.length / 2);
  const pins: BoxPin[] = ids.map((id, i) => {
    if (connector) {
      return { id, name: id, side: 'right' };
    }
    // DIP numbering: second half runs bottom to top on the right.
    return i < half ? { id, name: id, side: 'left' } : { id, name: id, side: 'right' };
  });
  const right = pins.filter((p) => p.side === 'right');
  const ordered = connector ? pins : [...pins.filter((p) => p.side === 'left'), ...right.reverse()];
  return boxSymbol(connector ? 'connector' : 'generic', ordered, { numbers: false });
}

function partBox(pins: readonly PartPin[]): SymbolDef {
  // Pins without a side go to the left.
  return boxSymbol(
    'box',
    pins.map((p) => ({ id: p.id, name: p.name, side: p.side ?? 'left' })),
    { numbers: true },
  );
}

export interface ComponentSymbol {
  readonly symbol: SymbolDef;
  readonly part: ResolvedPart;
  /** Drawn as a generic box because nothing better is known. */
  readonly generic: boolean;
  /** Pin names from the part (e.g. TRIG), by footprint pin id. */
  readonly pinNames: ReadonlyMap<string, string>;
}

/** Symbol for a component: from its part, from its footprint, or a generic box. */
export function symbolFor(component: ComponentInstance): ComponentSymbol {
  const part = resolvePart(component);
  const pinIds = component.pins.map((p) => p.id);
  const pinNames = new Map<string, string>();
  if (part.part) {
    for (const p of part.part.pins) {
      pinNames.set(p.id, p.name);
    }
    const symbol =
      part.part.symbol === 'box'
        ? partBox(part.part.pins)
        : fixedSymbol(part.part.symbol, (id) => pinNames.get(id) ?? id, pinIds);
    if (symbol) {
      return { symbol, part, generic: false, pinNames };
    }
  }
  // Footprints whose pin ids already say what they are have a default symbol.
  const fixed = builtinLibrary.get(component.footprint)?.symbol;
  if (fixed) {
    const symbol = fixedSymbol(fixed, (id) => id, pinIds);
    if (symbol) {
      return { symbol, part, generic: false, pinNames };
    }
  }
  return {
    symbol: genericSymbol(component),
    part,
    generic: !isConnector(component),
    pinNames,
  };
}
