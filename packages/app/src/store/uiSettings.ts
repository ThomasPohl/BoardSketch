import type { KeyValueStorage } from '../file/autosave';
import { DEFAULT_LABEL_FROM_PINS, LABEL_FROM_PINS, uiStore } from './uiStore';

/*
 * UI settings kept in the browser between visits. They are preferences of the
 * user, not part of the document, so they live next to (not inside) the autosave.
 */

export const LABEL_FROM_PINS_KEY = 'boardsketch.schematic.labelFromPins';

/** Stored "net labels from n pins", or the default if missing or not an offered choice. */
export function readLabelFromPins(storage: KeyValueStorage): number {
  let text: string | null;
  try {
    text = storage.getItem(LABEL_FROM_PINS_KEY);
  } catch {
    return DEFAULT_LABEL_FROM_PINS;
  }
  // `String(Infinity)` is "Infinity", which `Number` reads back.
  const value = text === null ? Number.NaN : Number(text);
  return (LABEL_FROM_PINS as readonly number[]).includes(value) ? value : DEFAULT_LABEL_FROM_PINS;
}

export function writeLabelFromPins(storage: KeyValueStorage, value: number): boolean {
  try {
    storage.setItem(LABEL_FROM_PINS_KEY, String(value));
    return true;
  } catch {
    // Storage disabled or full: the setting just lasts until the page is reloaded.
    return false;
  }
}

/** Restores the UI settings and stores every change; returns the unsubscribe function. */
export function persistUiSettings(storage: KeyValueStorage): () => void {
  uiStore.getState().setLabelFromPins(readLabelFromPins(storage));
  return uiStore.subscribe((state, previous) => {
    if (state.labelFromPins !== previous.labelFromPins) {
      writeLabelFromPins(storage, state.labelFromPins);
    }
  });
}
