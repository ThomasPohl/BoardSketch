import {
  addComponent,
  addWire,
  type BoardDocument,
  capacitorCeramic,
  capacitorElectrolytic,
  createComponent,
  createEmptyDocument,
  dip,
  type FootprintDef,
  type GridPos,
  led,
  type ParamValues,
  pinHeader,
  resistorAxial,
  toggleCut,
} from '@board-sketch/core';

const pos = (col: number, row: number): GridPos => ({ col, row });

/**
 * Example layout: NE555 astable LED blinker on a 30 × 20 board.
 *
 * Rails: row D (3) = VCC, row P (15) = GND. The IC sits on rows I–L with the
 * strips cut between its pin rows; row M is cut as well to separate C1− and R2.
 */
export function createDemoBoard(): BoardDocument {
  let doc = createEmptyDocument({
    cols: 30,
    rows: 20,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });

  const part = (
    def: FootprintDef,
    id: string,
    at: GridPos,
    value: string,
    params: ParamValues = {},
  ) => {
    doc = addComponent(doc, createComponent(doc, def, { id, position: at, params, value }));
  };
  const wire = (id: string, from: GridPos, to: GridPos) => {
    doc = addWire(doc, { id, from, to, side: 'top' });
  };

  // Strip cuts under the IC (between columns 15 and 16) and on row M.
  for (let row = 8; row <= 12; row++) {
    doc = toggleCut(doc, { id: `cut-${row}`, kind: 'gap', at: pos(15, row) });
  }

  part(pinHeader, 'j1', pos(1, 14), '5V', { pins: 2 });
  part(dip, 'u1', pos(14, 8), 'NE555', { pins: 8 });
  part(resistorAxial, 'r1', pos(21, 3), '1k', { pitch: 6 });
  part(resistorAxial, 'r2', pos(23, 9), '47k', { pitch: 3 });
  part(resistorAxial, 'r3', pos(9, 10), '470', { pitch: 6 });
  part(capacitorElectrolytic, 'c1', pos(6, 9), '10µ', { pitch: 3, diameter: 5 });
  part(capacitorCeramic, 'c2', pos(20, 11), '10n', { pitch: 2 });
  part(led, 'd1', pos(4, 16), 'red');

  wire('w-vcc-in', pos(3, 14), pos(3, 3)); // J1.1 → VCC rail
  wire('w-vcc-8', pos(19, 8), pos(19, 3)); // U1.8 VCC
  wire('w-vcc-4', pos(12, 11), pos(12, 3)); // U1.4 RESET → VCC
  wire('w-gnd-1', pos(11, 8), pos(11, 15)); // U1.1 GND
  wire('w-trig-thr', pos(13, 9), pos(20, 10)); // U1.2 TRIG ↔ U1.6 THR
  wire('w-r2-thr', pos(25, 12), pos(25, 10)); // R2 → THR
  wire('w-c1-gnd', pos(5, 12), pos(5, 15)); // C1− → GND
  wire('w-c2-gnd', pos(26, 13), pos(26, 15)); // C2 → GND
  wire('w-led-gnd', pos(6, 17), pos(6, 15)); // LED K → GND

  return doc;
}
