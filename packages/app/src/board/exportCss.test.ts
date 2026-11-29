import { describe, expect, it } from 'vitest';
import { boardExportCss, lightVariables, resolveVariables } from './exportCss';

const rules = [
  {
    selector: ':root',
    declarations: '--substrate: #d9c08a; --wire: #c0392b; color-scheme: light dark;',
  },
  { selector: '.substrate', declarations: 'fill: var(--substrate);' },
  { selector: '.wire line', declarations: 'stroke: var(--wire); stroke-width: 0.16;' },
  { selector: '.wire.selected line', declarations: 'stroke: var(--selection);' },
  { selector: ':is(.component, .band-swatch) .color-red', declarations: 'fill: #d0312d;' },
  { selector: '.toolbar button', declarations: 'padding: 0.25rem;' },
  { selector: '.cut-preview .cut-gap', declarations: 'fill: var(--hover);' },
];

describe('board export CSS', () => {
  it('reads the light variables from :root', () => {
    expect(lightVariables(rules)).toEqual(
      new Map([
        ['--substrate', '#d9c08a'],
        ['--wire', '#c0392b'],
      ]),
    );
  });

  it('resolves variables, with fallbacks', () => {
    const vars = new Map([['--a', 'red']]);
    expect(resolveVariables('fill: var(--a); stroke: var(--b, blue);', vars)).toBe(
      'fill: red; stroke: blue;',
    );
    expect(resolveVariables('fill: var(--missing);', vars)).toBe('fill: var(--missing);');
  });

  it('keeps board rules only, without interaction states or variables', () => {
    const css = boardExportCss(rules);
    expect(css).toBe(
      [
        '.substrate { fill: #d9c08a; }',
        '.wire line { stroke: #c0392b; stroke-width: 0.16; }',
        '.component .color-red { fill: #d0312d; }',
      ].join('\n'),
    );
  });
});
