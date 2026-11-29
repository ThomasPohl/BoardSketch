import { resolvePins } from '../derive/pins';
import type { ComponentInstance } from '../model/document';
import type { Point } from '../model/geometry';
import type { Rotation } from '../model/grid';
import {
  addShape,
  Bounds,
  inflate,
  overlaps,
  rotateDir,
  rotatePoint,
  textRect,
  transformShape,
  translate,
} from './geometry';
import type { Dir, SchematicShape, SymbolDef } from './symbols';
import type { PlacedText, SchematicRect } from './types';

export interface Prepared {
  readonly component: ComponentInstance;
  readonly symbol: SymbolDef;
  readonly generic: boolean;
  /** Local coordinates (rotation applied, origin at 0,0). */
  readonly shapes: readonly SchematicShape[];
  readonly pins: readonly { id: string; at: Point; dir: Dir }[];
  readonly texts: readonly PlacedText[];
  readonly box: SchematicRect;
  /** Box plus texts. */
  readonly extent: SchematicRect;
  /** Where the part sits on the board, in board holes. */
  readonly boardCentre: Point;
}

export function prepare(
  component: ComponentInstance,
  symbol: SymbolDef,
  generic: boolean,
): Prepared {
  const r: Rotation = symbol.rotatable ? component.rotation : 0;
  const f = (p: Point) => rotatePoint(p, r);
  const shapes = symbol.shapes.map((s) => transformShape(s, f));
  const pins = symbol.pins.map((p) => ({ id: p.id, at: f(p.at), dir: rotateDir(p.dir, r) }));
  const b = new Bounds();
  for (const s of shapes) {
    addShape(b, s);
  }
  for (const p of pins) {
    b.add(p.at.x, p.at.y);
  }
  const box = b.rect();

  // Designator and value: right of tall symbols, above wide ones and boxes.
  const texts: PlacedText[] = [];
  const lines: { text: string; role: PlacedText['role'] }[] = [
    { text: component.designator, role: 'designator' },
  ];
  if (component.value) {
    lines.push({ text: component.value, role: 'value' });
  }
  const isBox = symbol.id === 'box' || symbol.id === 'generic' || symbol.id === 'connector';
  if (!isBox && box.h >= box.w) {
    const midY = box.y + box.h / 2;
    const y0 = midY - (lines.length - 1) * 0.6;
    lines.forEach((l, i) => {
      texts.push({
        x: box.x + box.w + 0.6,
        y: y0 + i * 1.2,
        text: l.text,
        anchor: 'start',
        role: l.role,
      });
    });
  } else if (isBox) {
    // Above the body; right-aligned beside a top pin, otherwise left-aligned.
    const hasTop = pins.some((p) => p.dir === 'up');
    const bodyTop = hasTop ? box.y + 2 : box.y;
    const bodyLeft = pins.some((p) => p.dir === 'left') ? box.x + 2 : box.x;
    const bodyRight = pins.some((p) => p.dir === 'right') ? box.x + box.w - 2 : box.x + box.w;
    lines.forEach((l, i) => {
      texts.push({
        x: hasTop ? bodyRight : bodyLeft,
        y: bodyTop - 0.9 - (lines.length - 1 - i) * 1.2,
        text: l.text,
        anchor: hasTop ? 'end' : 'start',
        role: l.role,
      });
    });
  } else {
    lines.forEach((l, i) => {
      texts.push({
        x: box.x + box.w / 2,
        y: box.y - 0.9 - (lines.length - 1 - i) * 1.2,
        text: l.text,
        anchor: 'middle',
        role: l.role,
      });
    });
  }
  const e = new Bounds().addRect(box);
  for (const t of texts) {
    e.addRect(textRect(t.x, t.y, t.text, t.anchor));
  }

  const resolved = resolvePins(component);
  const centre =
    resolved.length === 0
      ? { x: component.position.col, y: component.position.row }
      : {
          x: resolved.reduce((s, p) => s + p.pos.col, 0) / resolved.length,
          y: resolved.reduce((s, p) => s + p.pos.row, 0) / resolved.length,
        };
  return {
    component,
    symbol,
    generic,
    shapes,
    pins,
    texts,
    box,
    extent: e.rect(),
    boardCentre: centre,
  };
}

/** Pushes symbols apart: each goes to the free spot nearest its target. */
export function place(items: readonly Prepared[], scale: number, gap: number): Point[] {
  const order = items
    .map((item, i) => ({ item, i }))
    .sort(
      (a, b) =>
        a.item.boardCentre.x - b.item.boardCentre.x ||
        a.item.boardCentre.y - b.item.boardCentre.y ||
        a.i - b.i,
    );
  const placed: SchematicRect[] = [];
  const origins: Point[] = new Array(items.length);
  for (const { item, i } of order) {
    const e = item.extent;
    const tx = Math.round(item.boardCentre.x * scale - (e.x + e.w / 2));
    const ty = Math.round(item.boardCentre.y * scale - (e.y + e.h / 2));
    const fits = (dx: number, dy: number) => {
      const r = inflate(translate(e, tx + dx, ty + dy), gap / 2);
      return !placed.some((p) => overlaps(p, r));
    };
    let best: Point | undefined;
    for (let d = 0; d < 400 && !best; d++) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let dx = -d; dx <= d; dx++) {
        for (const dy of Math.abs(dx) === d ? range(-d, d) : [-d, d]) {
          const dist = dx * dx + dy * dy * 1.2;
          if (dist < bestDist && fits(dx, dy)) {
            bestDist = dist;
            best = { x: tx + dx, y: ty + dy };
          }
        }
      }
    }
    const origin = best ?? { x: tx + 1000 + i * 50, y: ty };
    origins[i] = origin;
    placed.push(inflate(translate(e, origin.x, origin.y), gap / 2));
  }
  return origins;
}

export function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = a; i <= b; i++) {
    out.push(i);
  }
  return out;
}
