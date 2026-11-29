import type { KeyValueStorage } from '../file/autosave';
import { DEFAULT_LABEL_FROM_PINS, LABEL_FROM_PINS, uiStore } from './uiStore';

/*
 * UI settings kept in the browser between visits. They are preferences of the
 * user, not part of the document, so they live next to (not inside) the autosave.
 */

export const LABEL_FROM_PINS_KEY = 'boardsketch.schematic.labelFromPins';
export const AUTO_CUT_IC_KEY = 'boardsketch.board.autoCutIc';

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

/** Stored "cut strips under ICs" switch; on unless explicitly turned off. */
export function readAutoCutIc(storage: KeyValueStorage): boolean {
  try {
    return storage.getItem(AUTO_CUT_IC_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeAutoCutIc(storage: KeyValueStorage, on: boolean): boolean {
  try {
    storage.setItem(AUTO_CUT_IC_KEY, String(on));
    return true;
  } catch {
    return false;
  }
}

/** Restores the UI settings and stores every change; returns the unsubscribe function. */
export function persistUiSettings(storage: KeyValueStorage): () => void {
  uiStore.getState().setLabelFromPins(readLabelFromPins(storage));
  uiStore.getState().setAutoCutIc(readAutoCutIc(storage));
  return uiStore.subscribe((state, previous) => {
    if (state.labelFromPins !== previous.labelFromPins) {
      writeLabelFromPins(storage, state.labelFromPins);
    }
    if (state.autoCutIc !== previous.autoCutIc) {
      writeAutoCutIc(storage, state.autoCutIc);
    }
  });
}
