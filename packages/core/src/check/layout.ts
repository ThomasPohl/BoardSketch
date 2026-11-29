import { derive } from '../derive/derive';
import { resolvePins } from '../derive/pins';
import type { DerivedModel } from '../model/derived';
import type { BoardDocument } from '../model/document';
import { holeKey } from '../model/grid';
import { type PinRole, resolvePart } from '../schematic/parts';
import { HINT_LEVEL, type LayoutHint } from './hints';
import { icRowsShorted } from './ic-cuts';

/*
 * Layout checks beyond hard conflicts: typical mistakes and waste that the
 * model can detect. Pure functions returning codes; texts live in the app.
 */

type PinKey = string;
const pinKey = (componentId: string, pinId: string): PinKey => `${componentId}\u0000${pinId}`;

/** Net id of every pin on the board. */
function netOfPins(model: DerivedModel): Map<PinKey, number> {
  const map = new Map<PinKey, number>();
  for (const net of model.nets) {
    for (const p of net.pins) {
      map.set(pinKey(p.componentId, p.pinId), net.id);
    }
  }
  return map;
}

/**
 * Partition of the pins into nets, as a canonical string: equal strings mean
 * the same pins are connected, whatever the holes in between.
 */
function pinPartition(model: DerivedModel): string {
  return model.nets
    .filter((n) => n.pins.length > 0)
    .map((n) =>
      n.pins
        .map((p) => pinKey(p.componentId, p.pinId))
        .sort()
        .join('|'),
    )
    .sort()
    .join('\n');
}

/** Two-pin parts (resistors, diodes …) whose two pins are on the same net. */
export function pinsShortedToThemselves(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const nets = netOfPins(model);
  const hints: LayoutHint[] = [];
  for (const c of doc.components) {
    const [a, b] = c.pins;
    if (c.pins.length !== 2 || !a || !b) {
      continue;
    }
    const na = nets.get(pinKey(c.id, a.id));
    if (na !== undefined && na === nets.get(pinKey(c.id, b.id))) {
      hints.push({ kind: 'pin-shorted-to-itself', componentId: c.id, pinIds: [a.id, b.id] });
    }
  }
  return hints;
}

const opposite: Partial<Record<PinRole, readonly PinRole[]>> = {
  gnd: ['supply'],
  supply: ['gnd'],
};

/**
 * Parts with a known pinout whose GND or supply pin shares a net with a pin
 * of the opposite power role (of any part) or with one of its own outputs:
 * typically an IC or regulator inserted the wrong way round.
 */
export function icsPossiblyRotated(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const nets = netOfPins(model);
  const roles = new Map<PinKey, PinRole>();
  const parts = doc.components.map((c) => ({ c, part: resolvePart(c).part }));
  for (const { c, part } of parts) {
    for (const pin of part?.pins ?? []) {
      if (pin.role) {
        roles.set(pinKey(c.id, pin.id), pin.role);
      }
    }
  }
  const rolesOnNet = new Map<number, { key: PinKey; role: PinRole; componentId: string }[]>();
  for (const [key, role] of roles) {
    const net = nets.get(key);
    if (net === undefined) {
      continue;
    }
    const list = rolesOnNet.get(net) ?? [];
    list.push({ key, role, componentId: key.split('\u0000')[0] ?? '' });
    rolesOnNet.set(net, list);
  }

  const hints: LayoutHint[] = [];
  for (const { c, part } of parts) {
    if (!part) {
      continue;
    }
    const bad: string[] = [];
    for (const pin of part.pins) {
      const clash = opposite[pin.role ?? 'passive'];
      const net = nets.get(pinKey(c.id, pin.id));
      if (!clash || net === undefined) {
        continue;
      }
      const others = rolesOnNet.get(net) ?? [];
      const hit = others.some(
        (o) =>
          o.key !== pinKey(c.id, pin.id) &&
          (clash.includes(o.role) || (o.componentId === c.id && o.role === 'out')),
      );
      if (hit) {
        bad.push(pin.id);
      }
    }
    if (bad.length > 0) {
      hints.push({ kind: 'ic-possibly-rotated', componentId: c.id, pinIds: bad });
    }
  }
  return hints;
}

/** Cuts whose removal would not connect any pins that are separate now. */
export function redundantCuts(doc: BoardDocument, model: DerivedModel): LayoutHint[] {
  const before = pinPartition(model);
  // Cuts under pins are conflicts, not waste.
  const pinHoles = new Set(
    doc.components.flatMap((c) => resolvePins(c).map((p) => holeKey(p.pos))),
  );
  return doc.cuts
    .filter((cut) => !(cut.kind === 'hole' && pinHoles.has(holeKey(cut.at))))
    .filter((cut) => {
      const without = { ...doc, cuts: doc.cuts.filter((c) => c !== cut) };
      return pinPartition(derive(without)) === before;
    })
    .map((cut) => ({ kind: 'redundant-cut' as const, cutId: cut.id }));
}

/** Wires whose ends are already connected without them (e.g. along the same strip). */
export function redundantWires(doc: BoardDocument): LayoutHint[] {
  return doc.wires
    .filter((wire) => {
      const without = derive({ ...doc, wires: doc.wires.filter((w) => w !== wire) });
      const a = without.netOfHole.get(holeKey(wire.from));
      return a !== undefined && a === without.netOfHole.get(holeKey(wire.to));
    })
    .map((wire) => ({ kind: 'redundant-wire' as const, wireId: wire.id }));
}

/**
 * All layout hints of a document: warnings first, then infos, each group in
 * a stable order.
 *
 * @param model derived model of `doc`, if already at hand.
 */
export function checkLayout(doc: BoardDocument, model: DerivedModel = derive(doc)): LayoutHint[] {
  const rowsShorted = icRowsShorted(doc);
  // Shorted pin rows already explain a supply/GND clash of the same IC.
  const explained = new Set(rowsShorted.map((h) => h.componentId));
  const hints = [
    ...rowsShorted,
    ...pinsShortedToThemselves(doc, model),
    ...icsPossiblyRotated(doc, model).filter((h) => !explained.has(h.componentId)),
    ...redundantCuts(doc, model),
    ...redundantWires(doc),
  ];
  const rank = (h: LayoutHint) => (HINT_LEVEL[h.kind] === 'warning' ? 0 : 1);
  return hints.sort((a, b) => rank(a) - rank(b));
}
