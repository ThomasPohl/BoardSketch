import { describe, expect, it } from 'vitest';
import { ariaKeyShortcut, keyLabel } from './keyLabel';

describe('keyLabel', () => {
  it('uses Ctrl and plus signs outside macOS', () => {
    expect(keyLabel({ key: 's', mod: true }, false)).toBe('Ctrl+S');
    expect(keyLabel({ key: 's', mod: true, shift: true }, false)).toBe('Ctrl+Shift+S');
  });

  it('uses the macOS symbols in their usual order', () => {
    expect(keyLabel({ key: 'o', mod: true }, true)).toBe('⌘O');
    expect(keyLabel({ key: 's', mod: true, shift: true }, true)).toBe('⇧⌘S');
  });

  it('names the keys for aria-keyshortcuts', () => {
    expect(ariaKeyShortcut({ key: 's', mod: true, shift: true }, false)).toBe('Control+Shift+S');
    expect(ariaKeyShortcut({ key: 's', mod: true }, true)).toBe('Meta+S');
  });
});
