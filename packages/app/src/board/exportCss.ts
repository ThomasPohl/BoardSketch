/*
 * Styles for stand-alone board images. The app styles use CSS variables that
 * switch with the colour scheme; exported files must look the same everywhere
 * (Inkscape, other browsers) and never follow the app's dark theme, so the
 * board rules are copied with every variable replaced by its light value.
 */

/** A top-level style rule: selector and declarations. */
export interface CssRule {
  readonly selector: string;
  readonly declarations: string;
}

/** Board drawing classes whose rules go into an export. */
const BOARD_CLASSES = [
  'substrate',
  'strip',
  'hole',
  'labels',
  'cut-(gap|hole)',
  'wires?(-top|-bottom)?',
  'blob',
  'layer-',
  'net-',
  'component',
  'pad',
  'shape-',
  'color-',
  'pin-number',
  'value',
  'view-',
];
const BOARD_CLASS = new RegExp(`\\.(${BOARD_CLASSES.join('|')})`);

/** Interaction states that must not end up in a picture. */
const INTERACTIVE =
  /\.(selected|problem|ghost|band|conflict|fixed-mark|(cut|wire|blob)-preview|hole-(hover|pinned))(?![\w-])|:hover/;

/** Custom properties (`--name: value`) of the light `:root` rule. */
export function lightVariables(rules: readonly CssRule[]): Map<string, string> {
  const vars = new Map<string, string>();
  const root = rules.find((r) => r.selector.trim() === ':root');
  for (const m of root?.declarations.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g) ?? []) {
    if (m[1] && m[2]) {
      vars.set(m[1], m[2].trim());
    }
  }
  return vars;
}

/** Replaces `var(--name)` and `var(--name, fallback)` with values from `vars`. */
export function resolveVariables(text: string, vars: ReadonlyMap<string, string>): string {
  return text.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g,
    (all, name: string, fallback?: string) => vars.get(name) ?? fallback?.trim() ?? all,
  );
}

/**
 * The board rules of the app styles as stand-alone CSS for an SVG file.
 * `:is(.component, …)` becomes `.component`, which simple SVG renderers understand.
 */
export function boardExportCss(rules: readonly CssRule[]): string {
  const vars = lightVariables(rules);
  return rules
    .filter((r) => BOARD_CLASS.test(r.selector) && !INTERACTIVE.test(r.selector))
    .map((r) => {
      const selector = r.selector.replace(/:is\(\.component,\s*[^)]*\)/g, '.component');
      return `${selector} { ${resolveVariables(r.declarations, vars)} }`;
    })
    .join('\n');
}

/** Top-level style rules of the document's style sheets (rules inside `@media` are skipped). */
export function documentRules(): CssRule[] {
  const rules: CssRule[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      // Cross-origin style sheets cannot be read.
      continue;
    }
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        rules.push({ selector: rule.selectorText, declarations: rule.style.cssText });
      }
    }
  }
  return rules;
}
