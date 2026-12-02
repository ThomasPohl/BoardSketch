import { describe, expect, it } from 'vitest';
import { buildBom, takesIcSocket } from '../bom/bom';
import { isDualInline, oppositePins } from '../check/ic-cuts';
import { addComponent, createComponent } from '../edit/actions';
import { createEmptyDocument } from '../model/document';
import type { FootprintDef } from '../model/footprint';
import { sameValue } from '../reference/compare';
import { symbolFor } from '../schematic/symbols';
import { BUILTIN_FOOTPRINTS, builtinLibrary } from './builtin';

/*
 * Footprint traits are declared once on the definition; these tests check
 * that every module reading them treats all footprints with a trait alike.
 */

const empty = createEmptyDocument({
  cols: 40,
  rows: 40,
  type: 'stripboard',
  stripDirection: 'horizontal',
});
const place = (def: FootprintDef, value?: string) =>
  createComponent(empty, def, {
    id: def.id,
    position: { col: 5, row: 5 },
    ...(value ? { value } : {}),
  });
const withTrait = (trait: (def: FootprintDef) => unknown) => BUILTIN_FOOTPRINTS.filter(trait);

describe('footprint traits', () => {
  it('draws every footprint with a default symbol as that symbol', () => {
    expect(withTrait((d) => d.symbol).length).toBeGreaterThan(0);
    for (const def of withTrait((d) => d.symbol)) {
      const { symbol, generic } = symbolFor(place(def));
      expect({ id: def.id, symbol: symbol.id, generic }).toEqual({
        id: def.id,
        symbol: def.symbol,
        generic: false,
      });
    }
  });

  it('draws connectors as non-generic connector boxes', () => {
    for (const def of withTrait((d) => d.connector)) {
      const { symbol, generic } = symbolFor(place(def));
      expect({ id: def.id, symbol: symbol.id, generic }).toEqual({
        id: def.id,
        symbol: 'connector',
        generic: false,
      });
    }
  });

  it('compares and merges resistances as numbers for every resistive footprint', () => {
    const resistive = withTrait((d) => d.valueKind === 'resistance');
    expect(resistive.map((d) => d.id).sort()).toEqual([
      'ntc',
      'potentiometer',
      'resistor-axial',
      'trimmer',
    ]);
    for (const def of resistive) {
      expect(sameValue('4k7', '4700', def.id)).toBe(true);
      const doc = addComponent(addComponent(empty, place(def, '4k7')), {
        ...place(def, '4.7k'),
        id: 'second',
      });
      expect(buildBom(doc, builtinLibrary).lines.map((l) => l.quantity)).toEqual([2]);
    }
  });

  it('gives every dual in-line footprint opposite pin pairs and ICs an optional socket', () => {
    for (const def of withTrait((d) => d.dualInline)) {
      expect(isDualInline(def.id)).toBe(true);
      const c = place(def);
      // Pins connected inside the part may face each other (RESET on a module).
      const linked = c.pins.filter((p) => p.internal).length / 2;
      expect(oppositePins(c).length).toBeGreaterThanOrEqual(c.pins.length / 2 - linked);
      expect(oppositePins(c).length).toBeLessThanOrEqual(c.pins.length / 2);
      const doc = addComponent(empty, c);
      const bom = buildBom(doc, builtinLibrary, { icSockets: true });
      expect(bom.lines).toHaveLength(takesIcSocket(def) ? 2 : 1);
    }
    expect(takesIcSocket(builtinLibrary.get('dip'))).toBe(true);
    expect(isDualInline('resistor-axial')).toBe(false);
  });
});
