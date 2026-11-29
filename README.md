# BoardSketch

Web-based open-source tool for laying out stripboard (Veroboard) circuits.

BoardSketch keeps pins in the data model, derives occupancy and nets from it and highlights connected holes live while you design. Later versions will check your layout against a netlist (e.g. from KiCad).

> **Status:** early development, nothing usable yet.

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

## Repository layout

| Package | Purpose |
|---|---|
| [`packages/core`](packages/core) – `@board-sketch/core` | Data model, footprint library, net derivation, file format. No DOM, no UI, no translated strings. |
| [`packages/app`](packages/app) – `@board-sketch/app` | Web editor (React, SVG, i18n). |

## Languages

The editor ships in English and German. Translations live in `packages/app/src/locales/`; English is the reference language. A missing or extra key in another language is a TypeScript error.

## License

[Apache-2.0](LICENSE)
