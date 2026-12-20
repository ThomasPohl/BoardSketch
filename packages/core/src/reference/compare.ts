import { resolvePins } from '../derive/pins';
import { builtinLibrary } from '../library/builtin';
import { parseResistance } from '../library/resistor-code';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument, ComponentInstance } from '../model/document';
import type { GridPos } from '../model/grid';
import type { ReferenceNetlist, ReferenceNode } from '../model/reference';

/*
 * Design rule check against a reference netlist: are the parts of the
 * schematic on the board, and are their pins connected as in the schematic?
 * Components are matched by board id (references captured from the board),
 * else by designator.
 */

export interface PinRef {
  readonly componentId: string;
  readonly pinId: string;
}

export interface ValueMismatch {
  readonly componentId: string;
  readonly expected: string;
  readonly actual: string;
}

/** Pins that belong to different reference nets but are connected on the board. */
export interface Short {
  /** Names of the reference nets involved, sorted. */
  readonly nets: readonly string[];
  readonly pins: readonly PinRef[];
}

/** A reference net whose pins are split into several groups on the board. */
export interface Open {
  readonly net: string;
  readonly groups: readonly (readonly PinRef[])[];
}

/** A connection still to be made: a line between two pins of an open net. */
export interface Airwire {
  readonly net: string;
  readonly from: GridPos;
  readonly to: GridPos;
}

export interface ReferenceCheck {
  /** Designators of the reference that are not on the board. */
  readonly missing: readonly string[];
  /** Board components whose designator is not in the reference. */
  readonly extra: readonly string[];
  readonly valueMismatches: readonly ValueMismatch[];
  /** Reference pins that do not exist on the board component (pin numbering). */
  readonly unknownPins: readonly { readonly componentId: string; readonly pin: string }[];
  readonly shorts: readonly Short[];
  readonly opens: readonly Open[];
  /** Ratsnest: connections that would close every open net. */
  readonly airwires: readonly Airwire[];
}

export function isCheckClean(c: ReferenceCheck): boolean {
  return (
    c.missing.length === 0 &&
    c.extra.length === 0 &&
    c.valueMismatches.length === 0 &&
    c.unknownPins.length === 0 &&
    c.shorts.length === 0 &&
    c.opens.length === 0
  );
}

function normalizeValue(value: string): string {
  const compact = value.toLowerCase().replace(/\s+/g, '');
  const ascii = compact.replace(/µ|μ/g, 'u').replace(/(ω|ohms?)$/, '');
  // Capacitor values with and without unit: 100n = 100nF.
  return ascii.replace(/([pnum])f$/, '$1');
}

/** Whether two values mean the same part: `100n` = `100nF`, and `4k7` = `4.7k` for resistors. */
export function sameValue(a: string, b: string, footprint: string): boolean {
  if (normalizeValue(a) === normalizeValue(b)) {
    return true;
  }
  if (builtinLibrary.get(footprint)?.valueKind === 'resistance') {
    const ra = parseResistance(a);
    return ra !== null && ra === parseResistance(b);
  }
  return false;
}

/**
 * Pin of a board component for a reference node: same id, else the pin
 * function (e.g. "K"), else KiCad's numbering of diodes and LEDs (1 = K, 2 = A).
 */
export function matchPin(component: ComponentInstance, node: ReferenceNode): string | undefined {
  const ids = new Set(component.pins.map((p) => p.id));
  if (ids.has(node.pin)) {
    return node.pin;
  }
  const fn = node.pinfunction;
  if (fn) {
    const byName = component.pins.find((p) => p.id === fn || p.name === fn);
    if (byName) {
      return byName.id;
    }
  }
  if (ids.has('A') && ids.has('K') && ids.size === 2) {
    return node.pin === '1' ? 'K' : node.pin === '2' ? 'A' : undefined;
  }
  return undefined;
}

const key = (p: PinRef) => `${p.componentId}\u0000${p.pinId}`;
const compareText = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export function compareWithReference(
  doc: BoardDocument,
  model: DerivedModel,
  reference: ReferenceNetlist,
): ReferenceCheck {
  const refDesignators = new Set([
    ...reference.components.map((c) => c.ref),
    ...reference.nets.flatMap((n) => n.nodes.map((x) => x.ref)),
  ]);
  const byDesignator = matchComponents(doc, reference, refDesignators);
  const matched = new Set([...byDesignator.values()].map((c) => c.id));

  const missing = [...refDesignators].filter((d) => !byDesignator.has(d)).sort(compareText);
  const extra = doc.components.filter((c) => !matched.has(c.id)).map((c) => c.id);

  const valueMismatches: ValueMismatch[] = [];
  for (const rc of reference.components) {
    const c = byDesignator.get(rc.ref);
    if (c && rc.value && !sameValue(rc.value, c.value ?? '', c.footprint)) {
      valueMismatches.push({ componentId: c.id, expected: rc.value, actual: c.value ?? '' });
    }
  }

  // Board net of every pin, and position for the ratsnest.
  const boardNet = new Map<string, number>();
  for (const net of model.nets) {
    for (const p of net.pins) {
      boardNet.set(key(p), net.id);
    }
  }
  const pinPos = new Map<string, GridPos>();
  for (const c of doc.components) {
    for (const p of resolvePins(c)) {
      pinPos.set(key(p), p.pos);
    }
  }

  // Reference net of every board pin that appears in the reference.
  const unknownPins: { componentId: string; pin: string }[] = [];
  const refNetOf = new Map<string, string>();
  const refNetPins = new Map<string, PinRef[]>();
  for (const net of reference.nets) {
    const pins: PinRef[] = [];
    for (const node of net.nodes) {
      const c = byDesignator.get(node.ref);
      if (!c) {
        continue;
      }
      const pinId = matchPin(c, node);
      if (pinId === undefined) {
        unknownPins.push({ componentId: c.id, pin: node.pin });
        continue;
      }
      const pin = { componentId: c.id, pinId };
      pins.push(pin);
      refNetOf.set(key(pin), net.name);
    }
    refNetPins.set(net.name, pins);
  }

  // Shorts: board nets that contain pins of more than one reference net.
  const shorts: Short[] = [];
  for (const net of model.nets) {
    const names = new Set<string>();
    const pins: PinRef[] = [];
    for (const p of net.pins) {
      const name = refNetOf.get(key(p));
      if (name !== undefined) {
        names.add(name);
        pins.push(p);
      }
    }
    if (names.size > 1) {
      shorts.push({ nets: [...names].sort(compareText), pins });
    }
  }

  // Opens: reference nets whose pins lie on several board nets (or off the board).
  const opens: Open[] = [];
  const airwires: Airwire[] = [];
  for (const [name, pins] of refNetPins) {
    const groups = new Map<string, PinRef[]>();
    for (const p of pins) {
      const id = boardNet.get(key(p));
      // Pins off the board form a group of their own.
      const g = id === undefined ? `off:${key(p)}` : `net:${id}`;
      groups.set(g, [...(groups.get(g) ?? []), p]);
    }
    if (groups.size > 1) {
      const list = [...groups.values()];
      opens.push({ net: name, groups: list });
      airwires.push(...ratsnest(name, list, pinPos));
    }
  }

  return { missing, extra, valueMismatches, unknownPins, shorts, opens, airwires };
}

/**
 * Board component for every designator of the reference: by id first (a
 * reference captured from the board survives renaming), then by designator
 * among the components not matched yet.
 */
function matchComponents(
  doc: BoardDocument,
  reference: ReferenceNetlist,
  designators: ReadonlySet<string>,
): Map<string, ComponentInstance> {
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const result = new Map<string, ComponentInstance>();
  const used = new Set<string>();
  for (const rc of reference.components) {
    const c = rc.id === undefined ? undefined : byId.get(rc.id);
    if (c && !used.has(c.id) && !result.has(rc.ref)) {
      result.set(rc.ref, c);
      used.add(c.id);
    }
  }
  for (const c of doc.components) {
    if (!used.has(c.id) && designators.has(c.designator) && !result.has(c.designator)) {
      result.set(c.designator, c);
      used.add(c.id);
    }
  }
  return result;
}

const dist2 = (a: GridPos, b: GridPos) => (a.col - b.col) ** 2 + (a.row - b.row) ** 2;

/**
 * Shortest connections that join all groups of an open net (Prim's algorithm
 * over the groups, using the closest pin pair between two groups).
 */
function ratsnest(
  net: string,
  groups: readonly (readonly PinRef[])[],
  pinPos: ReadonlyMap<string, GridPos>,
): Airwire[] {
  const positions = groups
    .map((g) => g.flatMap((p) => pinPos.get(key(p)) ?? []))
    .filter((g) => g.length > 0);
  const [first, ...rest] = positions;
  if (!first) {
    return [];
  }
  const joined: GridPos[] = [...first];
  const remaining = [...rest];
  const wires: Airwire[] = [];
  while (remaining.length > 0) {
    let best: { index: number; from: GridPos; to: GridPos; d: number } | undefined;
    remaining.forEach((group, index) => {
      for (const a of joined) {
        for (const b of group) {
          const d = dist2(a, b);
          if (!best || d < best.d) {
            best = { index, from: a, to: b, d };
          }
        }
      }
    });
    if (!best) {
      break;
    }
    const { index, from, to } = best;
    wires.push({ net, from, to });
    joined.push(...(remaining[index] ?? []));
    remaining.splice(index, 1);
  }
  return wires;
}
