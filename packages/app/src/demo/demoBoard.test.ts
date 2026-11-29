import { builtinLibrary, derive, layoutSchematic, schematicConnectivity } from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { createDemoBoard } from './demoBoard';

describe('demo board', () => {
  const doc = createDemoBoard();
  const model = derive(doc, builtinLibrary);
  const designator = new Map(doc.components.map((c) => [c.id, c.designator]));

  /** Net of every pin as sorted "R1.2"-style lists. */
  const nets = model.nets
    .map((n) => n.pins.map((p) => `${designator.get(p.componentId)}.${p.pinId}`).sort())
    .filter((pins) => pins.length > 0)
    .map((pins) => pins.join(' '))
    .sort();

  it('has no conflicts and no outdated parts', () => {
    expect(model.conflicts).toEqual([]);
    expect(model.outdatedComponents).toEqual([]);
    expect(model.unknownFootprints).toEqual([]);
  });

  it('is wired as a 555 astable blinker', () => {
    expect(nets).toEqual(
      [
        'J1.1 R1.1 U1.4 U1.8', // VCC
        'C1.- C2.2 D1.K J1.2 U1.1', // GND
        'C1.+ R2.2 U1.2 U1.6', // TRIG / THR
        'R1.2 R2.1 U1.7', // DIS
        'R3.1 U1.3', // OUT
        'C2.1 U1.5', // CV
        'D1.A R3.2', // LED
      ].sort(),
    );
  });

  it('has a schematic with named power nets that matches the board', () => {
    const layout = layoutSchematic(doc, model);
    const byName = Object.fromEntries(
      layout.netlist.nets.map((n) => [
        n.name,
        n.nodes.map((p) => `${designator.get(p.componentId)}.${p.pinId}`).join(' '),
      ]),
    );
    expect(byName.VCC).toBe('J1.1 R1.1 U1.4 U1.8');
    expect(byName.GND).toBe('C1.- C2.2 D1.K J1.2 U1.1');
    expect(layout.netlist.warnings).toEqual([]);
    expect(layout.symbols.find((s) => s.componentId === 'u1')?.symbolId).toBe('box');

    const groups = schematicConnectivity(layout);
    const groupOf = (p: { componentId: string; pinId: string }) =>
      groups.get(`${p.componentId}\u0000${p.pinId}`);
    const seen = new Set<string | undefined>();
    for (const net of layout.netlist.nets) {
      const ids = new Set(net.nodes.map(groupOf));
      expect(ids.size, net.name).toBe(1);
      expect(seen.has([...ids][0]), net.name).toBe(false);
      seen.add([...ids][0]);
    }
  });
});
