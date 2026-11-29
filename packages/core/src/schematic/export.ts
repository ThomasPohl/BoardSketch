import { builtinLibrary } from '../library/builtin';
import type { Netlist, NetlistComponent, NetlistNet } from './netlist';

/*
 * Netlist exports. Plain text, no dependencies. Comments and headers are
 * English on purpose: the files are read by other tools, not by people
 * using the BoardSketch interface.
 */

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * What a component stands for: the symbol of its part, else the default
 * symbol of its footprint, `connector`, or the footprint id if nothing is known.
 */
function kindOf(c: NetlistComponent): string {
  const def = builtinLibrary.get(c.footprint);
  return c.part?.symbol ?? def?.symbol ?? (def?.connector ? 'connector' : c.footprint);
}

/** KiCad library symbol used for a component in the exported netlist. */
function kicadLibPart(c: NetlistComponent): string {
  switch (kindOf(c)) {
    case 'resistor':
      return 'R';
    case 'thermistor':
      return 'Thermistor_NTC';
    case 'potentiometer':
      return 'R_Potentiometer_Trim';
    case 'capacitor':
      return 'C';
    case 'capacitor-polarized':
      return 'C_Polarized';
    case 'inductor':
      return 'L';
    case 'crystal':
      return 'Crystal';
    case 'diode':
      return 'D';
    case 'led':
      return 'LED';
    case 'npn':
      return 'Q_NPN';
    case 'pnp':
      return 'Q_PNP';
    case 'nmos':
      return 'Q_NMOS';
    case 'pmos':
      return 'Q_PMOS';
    case 'connector':
      return `Conn_01x${String(c.pins.length).padStart(2, '0')}`;
    default:
      return c.part?.name ?? c.footprint;
  }
}

export interface ExportMeta {
  /** Title of the board, used as design source. */
  readonly title?: string;
  /** Generator string such as "BoardSketch 0.1.0". */
  readonly generator?: string;
  /** ISO date. */
  readonly date?: string;
}

/**
 * KiCad netlist (S-expression, version "E"), e.g. to compare against a KiCad
 * schematic or to import into Pcbnew. Footprints are referenced as
 * `BoardSketch:<footprint id>`.
 */
export function toKicadNetlist(netlist: Netlist, meta: ExportMeta = {}): string {
  const out: string[] = [];
  const generator = meta.generator ?? 'BoardSketch';
  out.push('(export (version "E")');
  out.push('  (design');
  out.push(`    (source ${quote(meta.title ?? 'board')})`);
  if (meta.date) {
    out.push(`    (date ${quote(meta.date)})`);
  }
  out.push(`    (tool ${quote(generator)}))`);
  out.push('  (components');
  for (const c of netlist.components) {
    out.push(`    (comp (ref ${quote(c.designator)})`);
    out.push(`      (value ${quote(c.value ?? '~')})`);
    out.push(`      (footprint ${quote(`BoardSketch:${c.footprint}`)})`);
    out.push(`      (libsource (lib "Device") (part ${quote(kicadLibPart(c))}) (description ""))`);
    out.push(`      (tstamps ${quote(c.id)}))`);
  }
  out.push('  )');
  out.push('  (nets');
  const designators = new Map(netlist.components.map((c) => [c.id, c]));
  netlist.nets.forEach((net, i) => {
    out.push(`    (net (code ${quote(String(i + 1))}) (name ${quote(net.name)})`);
    for (const node of net.nodes) {
      const c = designators.get(node.componentId);
      const fn = c?.pins.find((p) => p.id === node.pinId)?.name;
      const pinfunction = fn ? ` (pinfunction ${quote(fn)})` : '';
      out.push(
        `      (node (ref ${quote(c?.designator ?? '?')}) (pin ${quote(node.pinId)})${pinfunction})`,
      );
    }
    out[out.length - 1] += ')';
  });
  out.push('  )');
  out.push(')');
  return `${out.join('\n')}\n`;
}

/**
 * Converts a component value to SPICE notation: 4k7 → 4.7k, 10µ → 10u,
 * 1M → 1Meg, 2R2 → 2.2. Units (Ω, F, H, V) are dropped. Returns `undefined`
 * for values that are not plain numbers with a prefix.
 */
export function spiceValue(value: string): string | undefined {
  let v = value.trim().replace(/\s+/g, '').replace(/µ|μ/g, 'u');
  v = v.replace(/(Ω|ohms?|F|H|V)$/i, '');
  // RKM code: 4k7, 2R2, 0R1, R47, 4n7
  const rkm = /^(\d*)([RpnumkKMG])(\d+)$/.exec(v);
  if (rkm) {
    const [, whole, unit, frac] = rkm;
    v = `${whole || '0'}.${frac}${unit === 'R' ? '' : unit}`;
  }
  v = v.replace(/,/g, '.');
  const m = /^(\d+(?:\.\d+)?)([pnumkKMG]|R)?$/.exec(v);
  if (!m) {
    return undefined;
  }
  const [, num, unit] = m;
  switch (unit) {
    case undefined:
    case 'R':
      return num;
    case 'K':
    case 'k':
      return `${num}k`;
    case 'M':
      return `${num}Meg`;
    case 'G':
      return `${num}G`;
    default:
      return `${num}${unit}`;
  }
}

/** SPICE node name: GND becomes 0, other names are reduced to safe characters. */
function spiceNode(net: NetlistNet | undefined, unconnectedIndex: () => number): string {
  if (!net) {
    return `NC_${unconnectedIndex()}`;
  }
  if (net.kind === 'gnd' && net.name === 'GND') {
    return '0';
  }
  return net.name
    .replace(/\+/g, 'P')
    .replace(/-/g, 'M')
    .replace(/[^A-Za-z0-9_]/g, '_');
}

/** SPICE device name: the designator, prefixed with the device letter if needed. */
function spiceName(letter: string, designator: string): string {
  const safe = designator.replace(/[^A-Za-z0-9_]/g, '_');
  return safe.toUpperCase().startsWith(letter) ? safe : `${letter}${safe}`;
}

/**
 * SPICE netlist (.cir) for simulation. Passive parts and diodes are complete;
 * transistors and ICs reference models or subcircuits by their value, which
 * have to be added (`.model`, `.include`). Connectors become comments.
 */
export function toSpiceNetlist(netlist: Netlist, meta: ExportMeta = {}): string {
  const netOf = new Map<string, NetlistNet>();
  for (const net of netlist.nets) {
    for (const n of net.nodes) {
      netOf.set(`${n.componentId}\u0000${n.pinId}`, net);
    }
  }
  let nc = 0;
  const node = (c: NetlistComponent, pinId: string) =>
    spiceNode(netOf.get(`${c.id}\u0000${pinId}`), () => ++nc);
  const nodesByName = (c: NetlistComponent, names: readonly string[]) =>
    names.map((name) => {
      const pin = c.pins.find((p) => p.name === name) ?? c.pins.find((p) => p.id === name);
      return pin ? node(c, pin.id) : `NC_${++nc}`;
    });
  const value = (c: NetlistComponent, fallback: string) => {
    const v = c.value ? spiceValue(c.value) : undefined;
    return v ?? `{${fallback}}`;
  };
  const model = (c: NetlistComponent, fallback: string) =>
    (c.value ?? c.part?.name ?? fallback).replace(/[^A-Za-z0-9_]/g, '_') || fallback;

  const lines: string[] = [`* ${meta.title ?? 'board'}`, `* ${meta.generator ?? 'BoardSketch'}`];
  if (meta.date) {
    lines.push(`* ${meta.date}`);
  }
  const todo: string[] = [];
  for (const c of netlist.components) {
    const symbol = kindOf(c);
    const all = c.pins.map((p) => node(c, p.id));
    switch (symbol) {
      case 'resistor':
      case 'thermistor':
        lines.push(
          `${spiceName('R', c.designator)} ${nodesByName(c, ['1', '2']).join(' ')} ${value(c, 'R')}`,
        );
        break;
      case 'potentiometer': {
        const [a, w, b] = nodesByName(c, ['1', '2', '3']);
        const name = spiceName('R', c.designator);
        lines.push(
          `* ${c.designator}: trimmer ${c.value ?? ''}, set the wiper with {pos}`.trimEnd(),
        );
        lines.push(`${name}A ${a} ${w} {${value(c, 'R')}*pos}`);
        lines.push(`${name}B ${w} ${b} {${value(c, 'R')}*(1-pos)}`);
        todo.push('.param pos=0.5');
        break;
      }
      case 'capacitor':
        lines.push(
          `${spiceName('C', c.designator)} ${nodesByName(c, ['1', '2']).join(' ')} ${value(c, 'C')}`,
        );
        break;
      case 'capacitor-polarized':
        lines.push(
          `${spiceName('C', c.designator)} ${nodesByName(c, ['+', '-']).join(' ')} ${value(c, 'C')}`,
        );
        break;
      case 'inductor':
        lines.push(
          `${spiceName('L', c.designator)} ${nodesByName(c, ['1', '2']).join(' ')} ${value(c, 'L')}`,
        );
        break;
      case 'crystal':
        lines.push(`* ${c.designator} crystal ${c.value ?? ''}: ${all.join(' ')}`.trimEnd());
        break;
      case 'diode':
      case 'led': {
        const m = model(c, symbol === 'led' ? 'LED' : 'D');
        lines.push(`${spiceName('D', c.designator)} ${nodesByName(c, ['A', 'K']).join(' ')} ${m}`);
        todo.push(`.model ${m} D`);
        break;
      }
      case 'npn':
      case 'pnp': {
        const m = model(c, symbol.toUpperCase());
        lines.push(
          `${spiceName('Q', c.designator)} ${nodesByName(c, ['C', 'B', 'E']).join(' ')} ${m}`,
        );
        todo.push(`.model ${m} ${symbol.toUpperCase()}`);
        break;
      }
      case 'nmos':
      case 'pmos': {
        const m = model(c, symbol.toUpperCase());
        const [d, g, s] = nodesByName(c, ['D', 'G', 'S']);
        lines.push(`${spiceName('M', c.designator)} ${d} ${g} ${s} ${s} ${m}`);
        todo.push(`.model ${m} ${symbol === 'nmos' ? 'NMOS' : 'PMOS'}`);
        break;
      }
      case 'connector':
        lines.push(`* ${c.designator} connector: ${all.join(' ')}`);
        break;
      default: {
        const m = model(c, 'SUBCKT');
        const pinList = c.pins.map((p) => p.name ?? p.id).join(' ');
        lines.push(`* ${c.designator} pins ${pinList}`);
        lines.push(`${spiceName('X', c.designator)} ${all.join(' ')} ${m}`);
        todo.push(`.include ${m}.lib`);
      }
    }
  }
  const unique = [...new Set(todo)];
  if (unique.length > 0) {
    lines.push('* Models and subcircuits to provide:');
    lines.push(...unique.map((l) => (l.startsWith('.param') ? l : `* ${l}`)));
  }
  lines.push('.end');
  return `${lines.join('\n')}\n`;
}
