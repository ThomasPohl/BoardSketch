import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, commit, createHistory, redo, replacePresent, undo } from './history';

describe('history', () => {
  it('undoes and redoes commits', () => {
    let h = createHistory('a');
    h = commit(h, 'b');
    h = commit(h, 'c');
    expect(h.present).toBe('c');
    h = undo(h);
    expect(h.present).toBe('b');
    h = undo(h);
    expect(h.present).toBe('a');
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    expect(h.present).toBe('b');
    expect(canRedo(h)).toBe(true);
  });

  it('drops the redo stack on a new commit', () => {
    let h = commit(commit(createHistory('a'), 'b'), 'c');
    h = commit(undo(h), 'd');
    expect(h.present).toBe('d');
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe('b');
  });

  it('ignores no-op commits and empty undo/redo', () => {
    const h = createHistory('a');
    expect(commit(h, 'a')).toBe(h);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('replaces the present without a new entry', () => {
    let h = commit(createHistory('a'), 'b');
    h = replacePresent(h, 'b2');
    h = replacePresent(h, 'b3');
    expect(h.present).toBe('b3');
    expect(undo(h).present).toBe('a');
  });

  it('keeps at most `limit` past entries', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) {
      h = commit(h, i, 3);
    }
    expect(h.past).toEqual([7, 8, 9]);
  });
});
