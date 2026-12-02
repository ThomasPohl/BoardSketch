import { describe, expect, it } from 'vitest';
import { createComponent, setComponentsFixed } from '../edit/actions';
import { resistorAxial } from '../library/builtin';
import { createEmptyDocument } from '../model/document';
import { validateDocument } from './format';

const base = () => {
  const doc = createEmptyDocument({
    cols: 10,
    rows: 10,
    type: 'stripboard',
    stripDirection: 'horizontal',
  });
  const c = createComponent(doc, resistorAxial, { id: 'r1', position: { col: 2, row: 2 } });
  return { ...doc, components: [c] };
};

describe('fixed parts', () => {
  it('are marked and unmarked by an undoable action that returns the input if nothing changes', () => {
    const doc = base();
    expect(setComponentsFixed(doc, ['r1'], false)).toBe(doc);
    const fixed = setComponentsFixed(doc, ['r1'], true);
    expect(fixed.components[0]?.fixed).toBe(true);
    expect(setComponentsFixed(fixed, ['r1'], true)).toBe(fixed);
    const loose = setComponentsFixed(fixed, ['r1'], false);
    expect(loose.components[0] ? 'fixed' in loose.components[0] : true).toBe(false);
    // The input is not changed.
    expect(doc.components[0] ? 'fixed' in doc.components[0] : true).toBe(false);
  });

  it('survive saving and loading', () => {
    const fixed = setComponentsFixed(base(), ['r1'], true);
    const loaded = validateDocument(JSON.parse(JSON.stringify(fixed)));
    expect(loaded.components[0]?.fixed).toBe(true);
  });

  it('are loaded as not fixed if the flag is false or missing', () => {
    const raw = JSON.parse(JSON.stringify(base()));
    expect('fixed' in validateDocument(raw).components[0]!).toBe(false);
    raw.components[0].fixed = false;
    expect('fixed' in validateDocument(raw).components[0]!).toBe(false);
  });

  it('are rejected if the flag is not a boolean', () => {
    const raw = JSON.parse(JSON.stringify(base()));
    raw.components[0].fixed = 'yes';
    expect(() => validateDocument(raw)).toThrow();
  });
});
