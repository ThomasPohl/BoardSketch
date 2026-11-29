/*
 * Reader for KiCad netlists (S-expression format "E", as written by Eeschema
 * and by our own export). Only components and nets are read; everything else
 * is ignored, so the reader is tolerant of newer KiCad versions.
 */

/** A netlist from a schematic tool, used as the target for the board. */
export interface ReferenceNetlist {
  /** Design source (schematic file name), for display. */
  readonly source?: string;
  readonly components: readonly ReferenceComponent[];
  readonly nets: readonly ReferenceNet[];
}

export interface ReferenceComponent {
  /** Designator, e.g. "R1". */
  readonly ref: string;
  readonly value?: string;
  /** KiCad footprint, e.g. "Resistor_THT:R_Axial_…" (informational). */
  readonly footprint?: string;
}

export interface ReferenceNode {
  readonly ref: string;
  /** Pin number in the schematic symbol, e.g. "1" or "A". */
  readonly pin: string;
  /** Pin name in the schematic symbol, e.g. "K" or "GND", if given. */
  readonly pinfunction?: string;
}

export interface ReferenceNet {
  readonly name: string;
  readonly nodes: readonly ReferenceNode[];
}

type SExpr = string | SExpr[];

/** Parses one S-expression; throws on unbalanced input. */
function parseSExpr(text: string): SExpr {
  let i = 0;
  const skip = () => {
    while (i < text.length && /\s/.test(text.charAt(i))) {
      i++;
    }
  };
  const read = (): SExpr => {
    skip();
    const c = text.charAt(i);
    if (c === '(') {
      i++;
      const list: SExpr[] = [];
      for (;;) {
        skip();
        if (i >= text.length) {
          throw new Error('Unclosed list');
        }
        if (text.charAt(i) === ')') {
          i++;
          return list;
        }
        list.push(read());
      }
    }
    if (c === '"') {
      i++;
      let s = '';
      while (i < text.length && text.charAt(i) !== '"') {
        if (text.charAt(i) === '\\' && i + 1 < text.length) {
          i++;
        }
        s += text.charAt(i);
        i++;
      }
      if (i >= text.length) {
        throw new Error('Unclosed string');
      }
      i++;
      return s;
    }
    const start = i;
    while (i < text.length && !/[\s()"]/.test(text.charAt(i))) {
      i++;
    }
    if (start === i) {
      throw new Error(`Unexpected character at ${i}`);
    }
    return text.slice(start, i);
  };
  const result = read();
  skip();
  if (i < text.length) {
    throw new Error('Trailing content');
  }
  return result;
}

const isList = (e: SExpr | undefined): e is SExpr[] => Array.isArray(e);

/** Child lists of `list` whose first element is `name`. */
const children = (list: SExpr[], name: string): SExpr[][] =>
  list.filter((e): e is SExpr[] => isList(e) && e[0] === name);

/** String value of the first `(name value)` child. */
function field(list: SExpr[], name: string): string | undefined {
  const value = children(list, name)[0]?.[1];
  return typeof value === 'string' ? value : undefined;
}

/** Spreads an optional string only if present (exactOptionalPropertyTypes). */
const opt = <K extends string>(key: K, value: string | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, string>>;

export type KicadParseResult =
  | { readonly ok: true; readonly netlist: ReferenceNetlist }
  | { readonly ok: false; readonly error: 'syntax' | 'not-netlist' };

/** Reads a KiCad netlist file. Unnamed or empty nets and value "~" are dropped. */
export function parseKicadNetlist(text: string): KicadParseResult {
  let root: SExpr;
  try {
    root = parseSExpr(text);
  } catch {
    return { ok: false, error: 'syntax' };
  }
  if (!isList(root) || root[0] !== 'export') {
    return { ok: false, error: 'not-netlist' };
  }
  const design = children(root, 'design')[0];
  const components = children(root, 'components').flatMap((list) =>
    children(list, 'comp').flatMap((comp): ReferenceComponent[] => {
      const ref = field(comp, 'ref');
      const value = field(comp, 'value');
      return ref
        ? [
            {
              ref,
              ...opt('value', value && value !== '~' ? value : undefined),
              ...opt('footprint', field(comp, 'footprint') || undefined),
            },
          ]
        : [];
    }),
  );
  const nets = children(root, 'nets').flatMap((list) =>
    children(list, 'net').flatMap((net): ReferenceNet[] => {
      const nodes = children(net, 'node').flatMap((node): ReferenceNode[] => {
        const ref = field(node, 'ref');
        const pin = field(node, 'pin');
        return ref && pin ? [{ ref, pin, ...opt('pinfunction', field(node, 'pinfunction')) }] : [];
      });
      const name = field(net, 'name') ?? `Net-${field(net, 'code') ?? '?'}`;
      return nodes.length > 0 ? [{ name, nodes }] : [];
    }),
  );
  return {
    ok: true,
    netlist: { ...opt('source', design && field(design, 'source')), components, nets },
  };
}
