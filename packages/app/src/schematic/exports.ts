import {
  type ExportMeta,
  type SchematicLayout,
  toKicadNetlist,
  toSpiceNetlist,
} from '@board-sketch/core';
import type { TFunction } from 'i18next';
import { displayName, downloadText, GENERATOR } from '../file/fileActions';
import { fileStore } from '../file/fileStore';

/** Millimetres per schematic unit in exported SVG files (2.54 mm, like the board grid). */
const MM_PER_UNIT = 2.54;

/** Styles for a stand-alone SVG file (the app styles are not available there). */
const EXPORT_CSS = `
svg { background: #fff; }
line, rect, circle, polygon, polyline { fill: none; stroke: #1d1d1b; stroke-width: 0.15; stroke-linecap: round; stroke-linejoin: round; }
.filled { fill: #1d1d1b; }
text { font-family: system-ui, sans-serif; font-size: 1.1px; fill: #1d1d1b; dominant-baseline: central; stroke: none; }
text.small { font-size: 0.85px; }
.sch-value { fill: #4a4a46; }
.sch-wire { stroke: #1f5fa8; }
.sch-junction { fill: #1f5fa8; stroke: none; }
.sch-label-label rect { fill: #fff; }
.sch-nc line { stroke: #b0281f; }
.sch-hit, .sch-wire-hit, .sch-pin { display: none; }
`;

function baseName(t: TFunction): string {
  const { fileName } = fileStore.getState();
  return fileName ? displayName(fileName) : t('file.defaultName');
}

function meta(t: TFunction): ExportMeta {
  const { title } = fileStore.getState();
  return {
    title: title ?? baseName(t),
    generator: GENERATOR,
    date: new Date().toISOString(),
  };
}

/** The drawn schematic; only there while the schematic view is shown. */
export const schematicSvgElement = (): SVGSVGElement | null =>
  document.querySelector<SVGSVGElement>('svg.schematic-svg');

/** Downloads the schematic as a stand-alone SVG file at 2.54 mm per unit. */
export function exportSchematicSvg(
  svg: SVGSVGElement | null,
  layout: SchematicLayout,
  t: TFunction,
) {
  if (!svg) {
    return;
  }
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const { x, y, w, h } = layout.bounds;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  copy.setAttribute('width', `${(w * MM_PER_UNIT).toFixed(1)}mm`);
  copy.setAttribute('height', `${(h * MM_PER_UNIT).toFixed(1)}mm`);
  copy.removeAttribute('class');
  for (const el of copy.querySelectorAll('.in-net, .selected')) {
    el.classList.remove('in-net', 'selected');
  }
  for (const el of copy.querySelectorAll('.sch-hit, .sch-wire-hit, .sch-pin')) {
    el.remove();
  }
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = EXPORT_CSS;
  copy.prepend(style);
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}\n`;
  downloadText(`${baseName(t)}-${t('schematic.fileSuffix')}.svg`, text, 'image/svg+xml');
}

/** Downloads the netlist in KiCad format (.net). */
export function exportKicad(layout: SchematicLayout, t: TFunction) {
  downloadText(`${baseName(t)}.net`, toKicadNetlist(layout.netlist, meta(t)), 'text/plain');
}

/** Downloads the netlist for SPICE simulation (.cir). */
export function exportSpice(layout: SchematicLayout, t: TFunction) {
  downloadText(`${baseName(t)}.cir`, toSpiceNetlist(layout.netlist, meta(t)), 'text/plain');
}

/** Prints the schematic only (see the print rules in styles.css). */
export function printSchematic() {
  window.print();
}
