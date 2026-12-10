import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findShortcut, type KeyPress, SHORTCUTS, shortcutHelp } from './shortcuts';

const press = (key: string, mods: Partial<Omit<KeyPress, 'key'>> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

const helpFor = (p: KeyPress, view: 'board' | 'schematic' = 'board', blocked = false) =>
  findShortcut(p, view, blocked)?.help.action;

/** The table as the formatter lays it out: columns padded to the widest cell. */
function markdownTable(header: readonly string[], rows: readonly (readonly string[])[]) {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]?.length ?? 0)));
  const line = (cells: readonly string[]) =>
    `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(' | ')} |`;
  const rule = `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`;
  return [line(header), rule, ...rows.map(line)].join('\n');
}

describe('keyboard shortcuts', () => {
  it('finds file commands with Ctrl or Cmd, also while typing', () => {
    expect(helpFor(press('s', { ctrlKey: true }))).toBe('Save, open');
    expect(helpFor(press('o', { metaKey: true }), 'board', true)).toBe('Save, open');
    expect(helpFor(press('S', { ctrlKey: true, shiftKey: true }))).toMatch(/new file/);
  });

  it('tells undo from redo by Shift', () => {
    const undo = findShortcut(press('z', { ctrlKey: true }), 'board', false);
    const redo = findShortcut(press('Z', { ctrlKey: true, shiftKey: true }), 'board', false);
    const redoY = findShortcut(press('y', { ctrlKey: true }), 'board', false);
    expect(undo).toBeDefined();
    expect(redo).toBeDefined();
    expect(undo).not.toBe(redo);
    expect(redoY?.help).toBe(redo?.help);
  });

  it('uses plain letters only without Ctrl or Alt, and not while typing', () => {
    expect(helpFor(press('s'))).toBe('Switch between board and schematic');
    expect(helpFor(press('S', { shiftKey: true }))).toBe('Switch between board and schematic');
    expect(helpFor(press('s', { altKey: true }))).toBeUndefined();
    expect(helpFor(press('v'), 'board', true)).toBeUndefined();
  });

  it('accepts Shift where the key needs it (+ on many layouts)', () => {
    expect(helpFor(press('+', { shiftKey: true }))).toBe('Zoom in, out, fit board');
  });

  it('leaves board tools and zoom keys to the schematic', () => {
    for (const key of ['v', 'c', 'w', 'b', '+', '=', '-', '0']) {
      expect(helpFor(press(key), 'schematic')).toBeUndefined();
      expect(helpFor(press(key), 'board')).toBeDefined();
    }
    expect(helpFor(press('d', { ctrlKey: true }), 'schematic')).toBeUndefined();
    expect(helpFor(press('r'), 'schematic')).toBeDefined();
    expect(helpFor(press('Escape'), 'schematic')).toBeDefined();
  });

  it('opens the shortcut overview with ?, also where ? needs Shift', () => {
    expect(helpFor(press('?'))).toBe('Show keyboard shortcuts');
    expect(helpFor(press('?', { shiftKey: true }), 'schematic')).toBe('Show keyboard shortcuts');
    expect(helpFor(press('?'), 'board', true)).toBeUndefined();
  });

  it('lists every help row once, with its own id', () => {
    const ids = shortcutHelp().map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has no two shortcuts for the same key press', () => {
    const seen = new Set<string>();
    for (const s of SHORTCUTS) {
      const shifts = s.shift === undefined ? [false, true] : [s.shift];
      for (const key of s.keys) {
        for (const shift of shifts) {
          const id = `${s.mod ? 'mod+' : ''}${shift ? 'shift+' : ''}${key}`;
          expect(seen.has(id), id).toBe(false);
          seen.add(id);
        }
      }
    }
  });

  it('is documented in the README', () => {
    const readme = readFileSync(new URL('../../../../README.md', import.meta.url), 'utf8');
    const rows = shortcutHelp().map((h) => [h.keys, h.action]);
    expect(readme).toContain(markdownTable(['Key', 'Action'], rows));
  });
});
