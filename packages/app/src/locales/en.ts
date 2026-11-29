/**
 * English – reference language.
 * Every other locale must satisfy the `Translation` type, so missing or
 * extra keys are TypeScript errors.
 */
export const en = {
  app: {
    title: 'BoardSketch',
    tagline: 'Stripboard layout in the browser',
  },
  language: {
    label: 'Language',
  },
  board: {
    title: 'Stripboard',
    size: '{{cols}} × {{rows}} holes',
    stripDirection: {
      label: 'Strip direction',
      horizontal: 'Horizontal strips',
      vertical: 'Vertical strips',
    },
    view: {
      label: 'View',
      top: 'Component side',
      bottom: 'Copper side (mirrored)',
    },
  },
  toolbar: {
    new: 'New',
    example: 'Example',
    undo: 'Undo',
    undoHint: 'Undo (Ctrl+Z)',
    redo: 'Redo',
    redoHint: 'Redo (Ctrl+Shift+Z)',
  },
  status: {
    hole: 'Hole {{label}}',
    noHole: 'Point at a hole to see its net, click to pin it',
    net: 'Net: {{pins}}',
    netEmpty: 'Net without pins',
    pinned: '(pinned, Esc to release)',
    conflicts_one: '{{count}} conflict',
    conflicts_other: '{{count}} conflicts',
  },
  footprint: {
    'resistor-axial': { name: 'Resistor (axial)' },
    'diode-axial': { name: 'Diode (axial)' },
    'capacitor-ceramic': { name: 'Ceramic capacitor' },
    'capacitor-electrolytic': { name: 'Electrolytic capacitor (radial)' },
    led: { name: 'LED' },
    to92: { name: 'Transistor (TO-92)' },
    dip: { name: 'IC (DIP)' },
    'pin-header': { name: 'Pin header' },
    'terminal-block': { name: 'Terminal block' },
    trimmer: { name: 'Trimmer' },
    category: {
      passive: 'Passive',
      semiconductor: 'Semiconductors',
      ic: 'ICs',
      connector: 'Connectors',
    },
    param: {
      pitch: 'Pitch',
      pins: 'Pins',
      diameter: 'Diameter',
      size: 'Size',
      rowSpacing: 'Row spacing',
    },
  },
  conflict: {
    'multi-occupied': 'Hole is used more than once',
    'pin-on-drilled-hole': 'Pin sits on a drilled hole',
    'off-board': 'Outside the board',
  },
};

export type Translation = typeof en;
