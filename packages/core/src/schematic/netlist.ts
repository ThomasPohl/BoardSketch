import type { PartDef, PartSource, PinRole } from '../library/parts';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument, ComponentInstance } from '../model/document';
import { type ComponentSymbol, symbolFor } from './symbols';

/*
 * Netlist: the electrical content of a layout, independent of geometry.
 * Strips, cuts and wires disappear; only which pins are connected remains.
 * Also the basis for comparing a layout against an imported netlist.
 */

export interface NetlistNode {
  readonly componentId: string;
  readonly pinId: string;
}

/** `gnd`/`supply` nets are drawn with power symbols instead of wires. */
export type NetKind = 'gnd' | 'supply' | 'signal';

export interface NetlistNet {
  /** Id of the net in the derived model (`DerivedModel.nets`). */
  readonly id: number;
  /** "GND", "VCC" or "N3"; unique within the netlist. */
  readonly name: string;
  readonly kind: NetKind;
  /** At least two pins, sorted by designator and pin. */
  readonly nodes: readonly NetlistNode[];
}

export interface NetlistComponent {
  readonly id: string;
  readonly designator: string;
  readonly footprint: string;
  readonly value?: string;
  /** Part used for symbol and pin names, if any. */
  readonly part?: PartDef;
  readonly partSource: PartSource;
  readonly pins: readonly {
    readonly id: string;
    readonly name?: string;
    readonly role?: PinRole;
  }[];
}

/** Also used as translation key (`schematic.warning.<kind>`). */
export type SchematicWarningKind =
  | 'unconnected-pin'
  | 'split-power-net'
  | 'power-short'
  | 'generic-symbol'
  | 'part-mismatch';

export interface SchematicWarning {
  readonly kind: SchematicWarningKind;
  readonly componentId?: string;
  readonly pinId?: string;
  /** Net name, for power warnings. */
  readonly net?: string;
}

export interface Netlist {
  readonly components: readonly NetlistComponent[];
  readonly nets: readonly NetlistNet[];
  /** Pins without any other pin on their net (or off the board). */
  readonly unconnected: readonly NetlistNode[];
  readonly warnings: readonly SchematicWarning[];
  /** Symbols per component id, resolved once for netlist and layout. */
  readonly symbols: ReadonlyMap<string, ComponentSymbol>;
}

const GND_NAME = /^(GND|VSS|0V|AGND|DGND)$/i;
const SUPPLY_NAME = /^(VCC|VDD|V\+|VIN|\+?\d+(\.\d+)?V\d*)$/i;

/** Role of a pin from its part, or from a pin name such as "GND" in the snapshot. */
function roleOf(name: string | undefined, role: PinRole | undefined): PinRole | undefined {
  if (role) {
    return role;
  }
  if (name && GND_NAME.test(name)) {
    return 'gnd';
  }
  if (name && SUPPLY_NAME.test(name)) {
    return 'supply';
  }
  return undefined;
}

const compareText = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/**
 * Extracts the netlist from a document and its derived model.
 * Net ids are those of `derived.nets`; nets without pins are dropped.
 */
export function extractNetlist(doc: BoardDocument, derived: DerivedModel): Netlist {
  const symbols = new Map<string, ComponentSymbol>();
  const byId = new Map<string, ComponentInstance>();
  const warnings: SchematicWarning[] = [];
  const components: NetlistComponent[] = doc.components.map((c) => {
    const sym = symbolFor(c);
    symbols.set(c.id, sym);
    byId.set(c.id, c);
    const part = sym.part.part;
    if (sym.part.mismatch) {
      warnings.push({ kind: 'part-mismatch', componentId: c.id });
    }
    if (sym.generic) {
      warnings.push({ kind: 'generic-symbol', componentId: c.id });
    }
    const partPins = new Map(part?.pins.map((p) => [p.id, p]) ?? []);
    return {
      id: c.id,
      designator: c.designator,
      footprint: c.footprint,
      ...(c.value === undefined ? {} : { value: c.value }),
      ...(part ? { part } : {}),
      partSource: sym.part.source,
      pins: c.pins.map((pin) => {
        const pp = partPins.get(pin.id);
        const name = pp?.name ?? pin.name;
        const role = roleOf(name, pp?.role);
        return { id: pin.id, ...(name ? { name } : {}), ...(role ? { role } : {}) };
      }),
    };
  });

  const designatorOf = (id: string) => byId.get(id)?.designator ?? id;
  const sortNodes = (nodes: readonly NetlistNode[]) =>
    [...nodes].sort(
      (a, b) =>
        compareText(designatorOf(a.componentId), designatorOf(b.componentId)) ||
        compareText(a.pinId, b.pinId),
    );
  const pinInfo = new Map<string, { name?: string; role?: PinRole }>();
  for (const c of components) {
    for (const p of c.pins) {
      pinInfo.set(`${c.id}\u0000${p.id}`, p);
    }
  }

  const unconnected: NetlistNode[] = [];
  const connected = new Set<string>();
  type Draft = { id: number; nodes: NetlistNode[]; kind: NetKind; base: string | undefined };
  const drafts: Draft[] = [];
  for (const net of derived.nets) {
    if (net.pins.length === 0) {
      continue;
    }
    for (const p of net.pins) {
      connected.add(`${p.componentId}\u0000${p.pinId}`);
    }
    if (net.pins.length === 1) {
      unconnected.push(...net.pins);
      continue;
    }
    const nodes = sortNodes(net.pins);
    const infos = nodes.map((n) => pinInfo.get(`${n.componentId}\u0000${n.pinId}`) ?? {});
    const gnd = infos.find((i) => i.role === 'gnd');
    const supply = infos.find((i) => i.role === 'supply');
    let kind: NetKind = 'signal';
    let base: string | undefined;
    if (gnd) {
      kind = 'gnd';
      base = 'GND';
      if (supply) {
        warnings.push({ kind: 'power-short', net: `GND/${supply.name ?? 'VCC'}` });
      }
    } else if (supply) {
      kind = 'supply';
      base = (supply.name ?? 'VCC').toUpperCase();
    }
    drafts.push({ id: net.id, nodes, kind, base });
  }
  // Pins off the board or on no net at all.
  for (const c of doc.components) {
    for (const p of c.pins) {
      if (!connected.has(`${c.id}\u0000${p.id}`)) {
        unconnected.push({ componentId: c.id, pinId: p.id });
      }
    }
  }

  // Unique names. A power net that appears twice means the rail is split on the board.
  const used = new Set<string>();
  const nets: NetlistNet[] = [];
  let signal = 0;
  for (const d of drafts) {
    let name: string;
    if (d.base) {
      name = d.base;
      let n = 1;
      while (used.has(name)) {
        n++;
        name = `${d.base}_${n}`;
      }
      if (n === 2) {
        warnings.push({ kind: 'split-power-net', net: d.base });
      }
    } else {
      do {
        signal++;
        name = `N${signal}`;
      } while (used.has(name));
    }
    used.add(name);
    nets.push({ id: d.id, name, kind: d.kind, nodes: d.nodes });
  }

  const sortedUnconnected = sortNodes(unconnected);
  for (const n of sortedUnconnected) {
    warnings.push({ kind: 'unconnected-pin', componentId: n.componentId, pinId: n.pinId });
  }
  return { components, nets, unconnected: sortedUnconnected, warnings, symbols };
}
