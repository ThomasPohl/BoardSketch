import { describe, expect, it } from 'vitest';

/*
 * Allowed import directions between the folders of `core`. `model` is the
 * base everything else builds on; feature folders may use the folders below
 * them but not each other. A new folder must be added here on purpose.
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  model: [],
  library: ['model'],
  derive: ['model'],
  file: ['model'],
  edit: ['model', 'library', 'derive', 'file'],
  check: ['model', 'library', 'derive'],
  // The reference captured from the board takes its net names from the schematic netlist.
  reference: ['model', 'library', 'derive', 'schematic'],
  schematic: ['model', 'library', 'derive'],
  bom: ['model', 'library'],
  assembly: ['model', 'library', 'derive'],
  optimize: ['model', 'derive', 'check', 'library'],
};

declare global {
  interface ImportMeta {
    glob(
      pattern: string,
      options: { query: '?raw'; import: 'default'; eager: true },
    ): Record<string, string>;
  }
}

// Vite (and Vitest) replace this with the sources of all matching files.
const sources = import.meta.glob('./*/*.ts', { query: '?raw', import: 'default', eager: true });

/** Folder of each non-test source file and the core folders it imports from. */
function imports(): { file: string; folder: string; uses: string[] }[] {
  return Object.entries(sources)
    .filter(([file]) => !file.endsWith('.test.ts'))
    .map(([file, text]) => ({
      file,
      folder: file.split('/')[1] ?? '',
      uses: [...text.matchAll(/from '\.\.\/([a-z-]+)\//g)].map((m) => m[1] ?? ''),
    }));
}

describe('core layering', () => {
  it('finds the source files', () => {
    expect(imports().length).toBeGreaterThan(20);
  });

  it('only imports in the allowed directions', () => {
    const violations = imports().flatMap(({ file, folder, uses }) => {
      const allowed = ALLOWED[folder];
      if (!allowed) {
        return [`${file}: folder "${folder}" is missing in ALLOWED`];
      }
      return uses.filter((u) => !allowed.includes(u)).map((u) => `${file} imports ${u}`);
    });
    expect(violations).toEqual([]);
  });
});
