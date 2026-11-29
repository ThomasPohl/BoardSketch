import { afterEach, describe, expect, it } from 'vitest';
import type { KeyValueStorage } from '../file/autosave';
import {
  AUTO_CUT_IC_KEY,
  LABEL_FROM_PINS_KEY,
  persistUiSettings,
  readAutoCutIc,
  readLabelFromPins,
  writeAutoCutIc,
  writeLabelFromPins,
} from './uiSettings';
import { DEFAULT_LABEL_FROM_PINS, uiStore } from './uiStore';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('UI settings', () => {
  afterEach(() => {
    uiStore.getState().setLabelFromPins(DEFAULT_LABEL_FROM_PINS);
    uiStore.getState().setAutoCutIc(true);
  });

  it('keeps auto-cut for ICs on unless it was turned off', () => {
    const storage = memoryStorage();
    expect(readAutoCutIc(storage)).toBe(true);
    writeAutoCutIc(storage, false);
    expect(storage.data.get(AUTO_CUT_IC_KEY)).toBe('false');
    expect(readAutoCutIc(storage)).toBe(false);
    storage.data.set(AUTO_CUT_IC_KEY, 'garbage');
    expect(readAutoCutIc(storage)).toBe(true);
  });

  it('restores and stores the auto-cut switch', () => {
    const storage = memoryStorage();
    storage.data.set(AUTO_CUT_IC_KEY, 'false');
    const stop = persistUiSettings(storage);
    expect(uiStore.getState().autoCutIc).toBe(false);
    uiStore.getState().setAutoCutIc(true);
    expect(storage.data.get(AUTO_CUT_IC_KEY)).toBe('true');
    stop();
  });

  it('round-trips the label threshold, including "never"', () => {
    const storage = memoryStorage();
    expect(readLabelFromPins(storage)).toBe(DEFAULT_LABEL_FROM_PINS);
    writeLabelFromPins(storage, 4);
    expect(readLabelFromPins(storage)).toBe(4);
    writeLabelFromPins(storage, Number.POSITIVE_INFINITY);
    expect(readLabelFromPins(storage)).toBe(Number.POSITIVE_INFINITY);
  });

  it('falls back to the default for values that are not offered', () => {
    const storage = memoryStorage();
    for (const text of ['', 'abc', '9', '-1', 'NaN']) {
      storage.data.set(LABEL_FROM_PINS_KEY, text);
      expect(readLabelFromPins(storage)).toBe(DEFAULT_LABEL_FROM_PINS);
    }
  });

  it('copes with storage that throws', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readLabelFromPins(broken)).toBe(DEFAULT_LABEL_FROM_PINS);
    expect(writeLabelFromPins(broken, 4)).toBe(false);
  });

  it('restores the setting and stores changes', () => {
    const storage = memoryStorage();
    storage.data.set(LABEL_FROM_PINS_KEY, '5');
    const stop = persistUiSettings(storage);
    expect(uiStore.getState().labelFromPins).toBe(5);
    uiStore.getState().setLabelFromPins(10);
    expect(storage.data.get(LABEL_FROM_PINS_KEY)).toBe('10');
    stop();
    uiStore.getState().setLabelFromPins(3);
    expect(storage.data.get(LABEL_FROM_PINS_KEY)).toBe('10');
  });
});
