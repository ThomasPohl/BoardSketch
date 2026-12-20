# BoardSketch

Web-based open-source tool for laying out circuits on stripboard (Veroboard), perfboard, tripad boards, bus boards and breadboards.

BoardSketch keeps pins in the data model, derives occupancy and nets from it and highlights connected holes live while you design. Later versions will check your layout against a netlist (e.g. from KiCad).

**Try it:** <https://thomaspohl.github.io/BoardSketch/> – runs entirely in the browser, nothing is uploaded.

> **Status:** beta, under active development. All core features are in place. The file format is versioned, and older files are migrated automatically when opened. New features may still change.

## Features

- **Board:** any size; stripboard, perfboard (single pads), tripad (strips of three holes) or breadboard (columns of five on both sides of the channel, power rails along the edges) or a 17 × 19 bus board (blocks of three, a bus along each side, large corner pads); horizontal or vertical strips; component side and mirrored copper side view. Nets, cuts, checks and the optimizer follow the copper of the chosen board type
- **Parts:** resistor, ceramic and electrolytic capacitor, trimmer, potentiometer, NTC, inductor (axial, radial), crystal, diode, LED, TO-92, TO-126, TO-220, DIP ICs (4–40 pins), pin header, terminal block, push button, Arduino Nano and ESP32 DevKit modules – parametric where it matters (pitch, pin count, size)
- **Own footprints:** draw parts that are missing (relays, jacks, modules …) in a small editor – pins on the grid with numbers and names, a body from rectangles, circles and lines, category and designator. They are stored in the layout file, travel along when copying parts into another layout, update placed parts when changed, and can be exported and imported as `.footprint.json`
- **Resistors:** colour bands drawn from the value (`220`, `4k7`, `4,7 kΩ`, `R47`, `1M5`), 4 or 5 bands, power rating from 1/8 to 2 W with real body sizes, standing mount at pitch 1–2, and a warning when the body does not fit the pitch
- **Editing:** place, move (drag a wire end to move just that end), rotate, delete, rubber-band selection, strip cuts (knife or drill), wire bridges on either side, solder blobs between adjacent holes (not on breadboards), undo/redo, zoom and pan, keyboard shortcuts
- **Checks:** live nets (hover or click a hole to highlight everything connected to it) and conflicts such as two pins in one hole or a pin on a drilled hole
- **Schematic:** drawn automatically from the board – press S or use the switch in the header. Power nets (GND, VCC) get power symbols, other nets are wired or labelled. Hovering a net highlights it in both views. Transistors, regulators and ICs get real symbols when their type is recognised from the value (`BC547`, `NE555`, `7805`, …) or chosen in the properties. Export as SVG, KiCad netlist (`.net`) or SPICE netlist (`.cir`), or print
- **Shopping list:** bill of materials with equal parts merged, board size and wire lengths, optional IC sockets; tick off, copy as text, download as CSV or print
- **Files:** save and open `.boardsketch.json` (versioned, readable JSON; older versions are migrated on opening), saving straight back to the opened file in Chromium browsers (a download elsewhere), automatic backup in the browser

### Keyboard shortcuts

| Key                           | Action                                                   |
| ----------------------------- | -------------------------------------------------------- |
| Ctrl+S, Ctrl+O                | Save, open                                               |
| Ctrl+Shift+S                  | Save to a new file (where the browser supports it)       |
| Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y | Undo, redo                                               |
| Ctrl+A                        | Select all                                               |
| Ctrl+D                        | Duplicate selection                                      |
| Del, arrow keys               | Delete, move selection                                   |
| R                             | Rotate selection (or the part being placed)              |
| S                             | Switch between board and schematic                       |
| V / C / W / B                 | Select / cut / wire / solder blob tool                   |
| + / − / 0                     | Zoom in, out, fit board                                  |
| Esc                           | Back to select tool, clear selection, release pinned net |
| ?                             | Show keyboard shortcuts                                  |

## Development

Requirements: Node.js 22 (see `.nvmrc`) and pnpm (version pinned in `package.json`, e.g. via `corepack enable`).

```sh
pnpm install
pnpm dev          # start the editor at http://localhost:5173
pnpm test         # run unit tests
pnpm typecheck    # TypeScript checks for all packages
pnpm lint         # Biome lint + format check
pnpm build        # production build of the editor
```

CI runs lint, typecheck, tests and build on every pull request and deploys `main` to GitHub Pages.

## Repository layout

- [`packages/core`](packages/core) – `@board-sketch/core`: data model, footprint library, net derivation, bill of materials, schematic (netlist, symbols, layout, exports), file format. No DOM, no UI, no translated strings. `src/index.ts` lists the public API by name; helpers used only inside core are not exported.
- [`packages/app`](packages/app) – `@board-sketch/app`: web editor (React, SVG, i18n).

### Adding a footprint

Footprints are pure functions from parameters to pins and body shapes (`packages/core/src/library/builtin.ts`). A new one needs an entry in `BUILTIN_FOOTPRINTS`, its pin string in the library test, a name in every language (`packages/app/src/locales/`) and, if it should be offered as a ready-made part, an entry in `BUILTIN_PARTS` (`library/parts.ts`). Pins that are connected inside the part (e.g. the two pairs of a push button) share an `internal` group. Never change the pins of a published footprint id – saved files are compared against the library – add a new id instead.

What the rest of BoardSketch needs to know about a kind of part is declared as a trait on the definition, never by comparing footprint ids:

- `symbol`: schematic symbol when no part is chosen (pin ids must match the symbol), KiCad and SPICE export.
- `valueKind: 'resistance'`: values are compared and merged as numbers (`4k7` = `4700`) in the shopping list and the netlist check.
- `connector`: schematic box with all pins on one side, exported as `Conn_01xNN`.
- `dualInline`: the strips between the pin rows are cut automatically; optional IC socket in the shopping list.

`library/traits.test.ts` checks every built-in footprint that declares a trait.

Users can also draw their own footprints (`library/custom.ts`). These are stored in the document (`document.footprints`, ids start with `custom:`), have fixed pins and no parameters or traits. Code that looks up footprints takes the document's library from `libraryOf(doc)` instead of `builtinLibrary`, so custom footprints are drawn, placed, listed and checked like built-in ones.

## Languages

The editor ships in English and German. Translations live in `packages/app/src/locales/`; English is the reference language. A missing or extra key in another language is a TypeScript error.

## License

[Apache-2.0](LICENSE)
