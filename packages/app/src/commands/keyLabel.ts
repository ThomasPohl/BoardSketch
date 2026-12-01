/** A key combination as shown next to a command, e.g. in a menu. */
export interface KeyCombo {
  /** The main key, e.g. `S` or `O`. */
  readonly key: string;
  /** Ctrl, or Cmd on macOS. */
  readonly mod?: true;
  readonly shift?: true;
}

export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

/** Label in the platform's own style: `Ctrl+Shift+S` or `⇧⌘S`. */
export function keyLabel({ key, mod, shift }: KeyCombo, mac = IS_MAC): string {
  const main = key.toUpperCase();
  if (mac) {
    return `${shift ? '⇧' : ''}${mod ? '⌘' : ''}${main}`;
  }
  return [mod ? 'Ctrl' : '', shift ? 'Shift' : '', main].filter(Boolean).join('+');
}

/** Value for `aria-keyshortcuts`, e.g. `Control+Shift+S`. */
export function ariaKeyShortcut({ key, mod, shift }: KeyCombo, mac = IS_MAC): string {
  const modifier = mac ? 'Meta' : 'Control';
  return [mod ? modifier : '', shift ? 'Shift' : '', key.toUpperCase()].filter(Boolean).join('+');
}
