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
  file: {
    open: 'Open…',
    openHint: 'Open a BoardSketch file (Ctrl+O)',
    save: 'Save',
    saveHint: 'Download as a BoardSketch file (Ctrl+S)',
    untitled: 'Untitled',
    defaultName: 'board',
    unsaved: 'Changes not saved to a file',
    confirmDiscard: 'Discard the changes that have not been saved to a file?',
    drop: 'Drop a BoardSketch file to open it',
  },
  notice: {
    dismiss: 'Dismiss',
    restored: 'Your last session was restored from this browser.',
    opened: '“{{name}}” opened.',
    saved: 'Saved as “{{name}}” in your downloads.',
    readError: '“{{name}}” could not be read.',
    autosaveFailed: 'This browser does not allow saving a copy. Save your work as a file.',
    fileError: {
      'invalid-json': '“{{name}}” is not a valid JSON file.',
      'not-boardsketch': '“{{name}}” is not a BoardSketch file.',
      'newer-version':
        '“{{name}}” was made with a newer BoardSketch (file version {{version}}). Please update.',
      invalid: '“{{name}}” is damaged (problem at {{path}}).',
    },
  },
  tool: {
    label: 'Tools',
    select: 'Select',
    selectHint: 'Select and move (V)',
    cut: 'Cut',
    cutHint: 'Cut strips or drill holes (C)',
    wire: 'Wire',
    wireHint: 'Draw wire bridges (W)',
    place: 'Place',
    rotateHint: 'R rotates, Esc ends placing',
    zoomIn: 'Zoom in (+)',
    zoomOut: 'Zoom out (−)',
    zoomFit: 'Fit board (0)',
  },
  wire: {
    top: 'Component side',
    bottom: 'Copper side',
  },
  panel: {
    parts: 'Parts',
  },
  inspector: {
    title: 'Properties',
    board: 'Board',
    cols: 'Columns',
    rows: 'Rows',
    hint: 'Pick a part on the left and click on the board to place it. Drag empty space to select several items.',
    designator: 'Designator',
    value: 'Value',
    selected_one: '{{count}} item selected',
    selected_other: '{{count}} items selected',
    wireSide: 'Wire side',
    mixed: 'Mixed',
    rotate: 'Rotate (R)',
    delete: 'Delete (Del)',
    outdated: 'The library version of this part has different pins.',
    refresh: 'Update part',
    unknownFootprint: 'Unknown part type: it is kept, but cannot be edited.',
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
    to220: { name: 'Transistor / regulator (TO-220)' },
    ntc: { name: 'NTC thermistor' },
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
