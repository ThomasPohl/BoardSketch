import type { Translation } from './en';

export const de = {
  app: {
    title: 'BoardSketch',
    tagline: 'Streifenraster-Layout im Browser',
  },
  language: {
    label: 'Sprache',
  },
  board: {
    title: 'Streifenrasterplatine',
    size: '{{cols}} × {{rows}} Löcher',
    stripDirection: {
      label: 'Streifenrichtung',
      horizontal: 'Horizontale Streifen',
      vertical: 'Vertikale Streifen',
    },
    view: {
      label: 'Ansicht',
      top: 'Bestückungsseite',
      bottom: 'Lötseite (gespiegelt)',
    },
  },
  toolbar: {
    new: 'Neu',
    example: 'Beispiel',
    undo: 'Rückgängig',
    undoHint: 'Rückgängig (Strg+Z)',
    redo: 'Wiederholen',
    redoHint: 'Wiederholen (Strg+Umschalt+Z)',
  },
  status: {
    hole: 'Loch {{label}}',
    noHole: 'Zeiger auf ein Loch zeigt sein Netz, Klick hält es fest',
    net: 'Netz: {{pins}}',
    netEmpty: 'Netz ohne Pins',
    pinned: '(festgehalten, Esc zum Lösen)',
    conflicts_one: '{{count}} Konflikt',
    conflicts_other: '{{count}} Konflikte',
  },
  footprint: {
    'resistor-axial': { name: 'Widerstand (axial)' },
    'diode-axial': { name: 'Diode (axial)' },
    'capacitor-ceramic': { name: 'Keramikkondensator' },
    'capacitor-electrolytic': { name: 'Elektrolytkondensator (radial)' },
    led: { name: 'LED' },
    to92: { name: 'Transistor (TO-92)' },
    dip: { name: 'IC (DIP)' },
    'pin-header': { name: 'Stiftleiste' },
    'terminal-block': { name: 'Schraubklemme' },
    trimmer: { name: 'Trimmer' },
    category: {
      passive: 'Passiv',
      semiconductor: 'Halbleiter',
      ic: 'ICs',
      connector: 'Steckverbinder',
    },
    param: {
      pitch: 'Rastermaß',
      pins: 'Pins',
      diameter: 'Durchmesser',
      size: 'Größe',
      rowSpacing: 'Reihenabstand',
    },
  },
  conflict: {
    'multi-occupied': 'Loch ist mehrfach belegt',
    'pin-on-drilled-hole': 'Pin liegt auf einem gebohrten Loch',
    'off-board': 'Außerhalb der Platine',
  },
} satisfies Translation;
