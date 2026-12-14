import {
  type BoardDocument,
  type DerivedModel,
  GRID_PITCH_MM,
  type GridPos,
  libraryOf,
  netAt,
  type Side,
} from '@board-sketch/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { boardExportCss, documentRules } from './exportCss';
import {
  ComponentGraphic,
  ComponentLabel,
  CutLayer,
  LabelLayer,
  MARGIN,
  NetLayer,
  StaticLayer,
  WireLayer,
} from './layers';
import { visualOf } from './visuals';

const EMPTY: ReadonlySet<string> = new Set();

/**
 * What is drawn: `all` like the editor; `cut` only copper, cuts (large
 * markers) and copper-side bridges, for marking cuts on the real board;
 * `assembly` parts and top-side wires, without copper-side items.
 */
export type ImageContent = 'all' | 'cut' | 'assembly';

export interface BoardImageOptions {
  /** Title of the image (project name); defaults to "BoardSketch". */
  readonly title?: string;
  readonly content?: ImageContent;
  /** `bottom` = copper side, mirrored left–right like the board view. */
  readonly side: Side;
  /** Row and column labels around the board. */
  readonly coordinates: boolean;
  /** Designators, values and pin labels. */
  readonly labels: boolean;
  /** Hole whose net is highlighted, if any. */
  readonly highlight: GridPos | null;
}

export const DEFAULT_IMAGE_OPTIONS: BoardImageOptions = {
  side: 'top',
  coordinates: true,
  labels: true,
  highlight: null,
};

/** Drawing area in grid units: the board plus the margin for labels. */
export function imageBounds(doc: BoardDocument) {
  const { cols, rows } = doc.board;
  return { x: -MARGIN, y: -MARGIN, w: cols - 1 + 2 * MARGIN, h: rows - 1 + 2 * MARGIN };
}

/** The board as a static SVG element tree, drawn with the same layers as the editor. */
function BoardImage({
  doc,
  model,
  options,
  css,
}: {
  doc: BoardDocument;
  model: DerivedModel;
  options: BoardImageOptions;
  css: string;
}) {
  const { board } = doc;
  const library = libraryOf(doc);
  const content = options.content ?? 'all';
  const parts = content !== 'cut';
  const copper = content !== 'assembly';
  const mirrored = options.side === 'bottom';
  const mirror = mirrored ? `translate(${board.cols - 1} 0) scale(-1 1)` : undefined;
  const net = options.highlight ? netAt(model, options.highlight) : undefined;
  const netPins = new Map<string, Set<string>>();
  for (const p of net?.pins ?? []) {
    netPins.set(p.componentId, (netPins.get(p.componentId) ?? new Set()).add(p.pinId));
  }
  const netWires = new Set(net?.wires ?? []);
  const b = imageBounds(doc);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={`board view-${options.side} content-${content}`}
      viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
      width={`${(b.w * GRID_PITCH_MM).toFixed(2)}mm`}
      height={`${(b.h * GRID_PITCH_MM).toFixed(2)}mm`}
    >
      <title>{options.title ?? 'BoardSketch'}</title>
      <style>{css}</style>
      <g transform={mirror}>
        <StaticLayer board={board} side={options.side} />
        {copper && <CutLayer board={board} cuts={doc.cuts} />}
        {net && <NetLayer board={board} net={net} cuts={doc.cuts} className="net-active" />}
        {copper && <WireLayer wires={doc.wires} side="bottom" highlighted={netWires} />}
        {parts && (
          <g className="layer-components">
            {doc.components.map((c) => (
              <ComponentGraphic
                key={c.id}
                visual={visualOf(c, library)}
                selected={false}
                netPins={netPins.get(c.id) ?? EMPTY}
                problem={false}
              />
            ))}
          </g>
        )}
        {parts && <WireLayer wires={doc.wires} side="top" highlighted={netWires} />}
      </g>
      {options.coordinates && <LabelLayer board={board} mirrored={mirrored} />}
      {parts && options.labels && (
        <g className="layer-component-labels">
          {doc.components.map((c) => (
            <ComponentLabel
              key={c.id}
              component={c}
              board={board}
              mirrored={mirrored}
              library={library}
            />
          ))}
        </g>
      )}
    </svg>
  );
}

/** Extra rules for the cut sheet: cut markers large enough to find on the real board. */
const CUT_SHEET_CSS = `
.content-cut .cut-gap, .content-cut .cut-hole { fill: #fff; stroke: #000; stroke-width: 0.08; }
.content-cut .cut-hole { r: 0.42; }
.content-cut .wires-bottom .wire line { stroke-width: 0.22; }
`;

/** Stand-alone SVG file text: styles inlined, light colours, 2.54 mm per hole. */
export function boardSvg(doc: BoardDocument, model: DerivedModel, options: BoardImageOptions) {
  const css = boardExportCss(documentRules()) + CUT_SHEET_CSS;
  const markup = renderToStaticMarkup(
    <BoardImage doc={doc} model={model} options={options} css={css} />,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}\n`;
}

/** PNG resolutions: pixels per hole. */
export const PNG_SCALES = [1, 2, 4] as const;
export type PngScale = (typeof PNG_SCALES)[number];
const PX_PER_HOLE = 24;

/** Rasterises the SVG through a canvas. */
export async function boardPng(
  svg: string,
  doc: BoardDocument,
  scale: PngScale,
  background: 'white' | 'transparent',
): Promise<Blob> {
  const b = imageBounds(doc);
  const width = Math.round(b.w * PX_PER_HOLE * scale);
  const height = Math.round(b.h * PX_PER_HOLE * scale);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(width, height);
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context not available');
    }
    if (background === 'white') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('PNG encoding failed'));
        }
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** File name such as `amp-board-top.svg`. */
export function imageFileName(project: string, side: Side, extension: 'svg' | 'png'): string {
  return `${project}-board-${side}.${extension}`;
}
