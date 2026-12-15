import {
  addPos,
  type Board,
  type BodyShape,
  boardStrips,
  builtinLibrary,
  type ComponentInstance,
  type Conflict,
  type Cut,
  colLabel,
  type FootprintLibrary,
  type GridPos,
  gapPartner,
  holeKey,
  type Net,
  nextAlongStrip,
  padKinds,
  resolvePart,
  resolvePins,
  rotateOffset,
  rowLabel,
  type Side,
  stripHoles,
  type Wire,
} from '@board-sketch/core';
import { memo } from 'react';

const EMPTY: ReadonlySet<string> = new Set();

/** Space around the hole grid for labels, in grid units. */
export const MARGIN = 1.2;
const HOLE_RADIUS = 0.17;
const STRIP_HALF_WIDTH = 0.4;
/** Copper ring of a single pad (perfboard). */
const PAD_RADIUS = 0.36;
/** Copper of a large pad (busboard corners); the neighbouring holes are bare. */
const LARGE_PAD_RADIUS = 0.7;

/** Board types with plated-through holes: copper rings on the component side too. */
const PLATED_THROUGH: ReadonlySet<Board['type']> = new Set(['tripad', 'busboard']);
/**
 * Board types whose copper side has a ring on every hole of a strip, joined by
 * straight traces narrower than the rings.
 */
const RINGED_STRIPS: ReadonlySet<Board['type']> = new Set(['busboard']);
/** Half the width of a trace between rings: about 70 % of the ring diameter. */
const TRACE_HALF_WIDTH = 0.7 * PAD_RADIUS;

/** [0, 1, …, n - 1] */
export function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

/** Column as drawn: mirrored in the copper-side view. */
export const displayCol = (board: Board, mirrored: boolean, col: number) =>
  mirrored ? board.cols - 1 - col : col;

/**
 * Substrate, copper (strips and single pads) and holes. Only re-renders when the
 * board or the side changes.
 *
 * Tripad and bus boards are plated through: from the component side only the
 * copper ring of every hole shows, so there the strips are only outlined. On
 * the copper side of a bus board the strips are rings joined by narrower traces.
 */
export const StaticLayer = memo(function StaticLayer({
  board,
  side = 'top',
}: {
  board: Board;
  side?: Side;
}) {
  const { cols, rows } = board;
  const strips = boardStrips(board);
  const kinds = padKinds(board);
  const platedTop = PLATED_THROUGH.has(board.type) && side === 'top';
  const ringedBottom = RINGED_STRIPS.has(board.type) && side === 'bottom';
  const rings = platedTop || ringedBottom;
  const stripHalfWidth = ringedBottom ? TRACE_HALF_WIDTH : STRIP_HALF_WIDTH;
  // Holes on a strip; bare holes (e.g. next to the large pads of a bus board) get no ring.
  const stripHoleKeys = new Set(rings ? strips.flatMap((s) => stripHoles(s).map(holeKey)) : []);
  const holes = [];
  const pads = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const key = holeKey({ col, row });
      // Holes on no strip: a pad, a large pad, or bare (e.g. outside the breadboard strips)
      const kind = kinds[row * cols + col];
      if (kind !== 'none') {
        const r = kind === 'large' ? LARGE_PAD_RADIUS : PAD_RADIUS;
        pads.push(<circle key={key} className="strip" cx={col} cy={row} r={r} />);
      } else if (stripHoleKeys.has(key)) {
        // Copper ring of a hole on a strip.
        pads.push(<circle key={key} className="strip" cx={col} cy={row} r={PAD_RADIUS} />);
      }
      holes.push(<circle key={key} className="hole" cx={col} cy={row} r={HOLE_RADIUS} />);
    }
  }
  return (
    <g className="layer-static">
      <rect
        className="substrate"
        x={-MARGIN + 0.5}
        y={-MARGIN + 0.5}
        width={cols - 1 + 2 * MARGIN - 1}
        height={rows - 1 + 2 * MARGIN - 1}
      />
      <g className="strips">
        {strips.map((s) => {
          const minCol = Math.min(s.from.col, s.to.col);
          const minRow = Math.min(s.from.row, s.to.row);
          return (
            <rect
              key={`${holeKey(s.from)}-${holeKey(s.to)}`}
              className={platedTop ? 'strip-outline' : 'strip'}
              x={minCol - stripHalfWidth}
              y={minRow - stripHalfWidth}
              width={Math.abs(s.to.col - s.from.col) + 2 * stripHalfWidth}
              height={Math.abs(s.to.row - s.from.row) + 2 * stripHalfWidth}
            />
          );
        })}
        {pads}
      </g>
      <g className="holes">{holes}</g>
    </g>
  );
});

/** Row and column labels; drawn outside the mirrored group so text stays readable. */
export const LabelLayer = memo(function LabelLayer({
  board,
  mirrored,
}: {
  board: Board;
  mirrored: boolean;
}) {
  return (
    <g className="labels">
      {range(board.cols).map((col) => (
        <text key={`c${col}`} x={displayCol(board, mirrored, col)} y={-0.9}>
          {colLabel(col)}
        </text>
      ))}
      {range(board.rows).map((row) => (
        <text key={`r${row}`} x={mirrored ? board.cols - 0.1 : -0.9} y={row}>
          {rowLabel(row)}
        </text>
      ))}
    </g>
  );
});

/** Strip cuts: knife cuts across the strip and drilled holes. */
export const CutLayer = memo(function CutLayer({
  board,
  cuts,
  selected = EMPTY,
  className = 'layer-cuts',
}: {
  board: Board;
  cuts: readonly Pick<Cut, 'id' | 'kind' | 'at'>[];
  selected?: ReadonlySet<string>;
  className?: string;
}) {
  return (
    <g className={className}>
      {cuts.map((cut) => {
        const sel = selected.has(cut.id) ? ' selected' : '';
        if (cut.kind === 'hole') {
          return (
            <circle
              key={cut.id}
              className={`cut-hole${sel}`}
              cx={cut.at.col}
              cy={cut.at.row}
              r={0.36}
            />
          );
        }
        const next = gapPartner(board, cut.at);
        const horizontal = next.row === cut.at.row;
        const cx = (cut.at.col + next.col) / 2;
        const cy = (cut.at.row + next.row) / 2;
        const long = 2 * STRIP_HALF_WIDTH + 0.08;
        const short = 0.22;
        return (
          <rect
            key={cut.id}
            className={`cut-gap${sel}`}
            x={cx - (horizontal ? short : long) / 2}
            y={cy - (horizontal ? long : short) / 2}
            width={horizontal ? short : long}
            height={horizontal ? long : short}
          />
        );
      })}
    </g>
  );
});

/**
 * Highlight of one net: its holes plus the copper between directly connected
 * neighbours, so the reader sees exactly which strip sections are involved.
 */
export function NetLayer({
  board,
  net,
  cuts,
  className,
}: {
  board: Board;
  net: Net;
  cuts: readonly Cut[];
  className: string;
}) {
  const inNet = new Set(net.holes.map(holeKey));
  const blocked = new Set(cuts.map((c) => `${c.kind}:${holeKey(c.at)}`));
  const segments = net.holes.flatMap((h) => {
    const n = nextAlongStrip(board, h);
    if (!n) {
      return [];
    }
    const connected =
      inNet.has(holeKey(n)) &&
      !blocked.has(`gap:${holeKey(h)}`) &&
      !blocked.has(`hole:${holeKey(h)}`) &&
      !blocked.has(`hole:${holeKey(n)}`);
    return connected ? [<line key={holeKey(h)} x1={h.col} y1={h.row} x2={n.col} y2={n.row} />] : [];
  });
  return (
    <g className={`layer-net ${className}`}>
      <g className="net-strips">{segments}</g>
      <g className="net-holes">
        {net.holes.map((h) => (
          <circle key={holeKey(h)} cx={h.col} cy={h.row} r={0.3} />
        ))}
      </g>
    </g>
  );
}

/** Half the width of a solder blob, in grid units: a bit more than a pad. */
const BLOB_RADIUS = 0.3;

/** A solder blob: a rounded bar of solder over two adjacent holes. */
export function BlobShape({
  from,
  to,
  className,
}: {
  from: GridPos;
  to: GridPos;
  className?: string;
}) {
  const x = Math.min(from.col, to.col) - BLOB_RADIUS;
  const y = Math.min(from.row, to.row) - BLOB_RADIUS;
  return (
    <rect
      className={className}
      x={x}
      y={y}
      width={Math.abs(to.col - from.col) + 2 * BLOB_RADIUS}
      height={Math.abs(to.row - from.row) + 2 * BLOB_RADIUS}
      rx={BLOB_RADIUS}
    />
  );
}

/** CSS classes of a wire or solder blob. */
function wireClass(w: Wire, highlighted: ReadonlySet<string>, selected: ReadonlySet<string>) {
  const classes = [w.blob ? 'blob' : 'wire'];
  if (highlighted.has(w.id)) {
    classes.push('in-net');
  }
  if (selected.has(w.id)) {
    classes.push('selected');
  }
  return classes.join(' ');
}

export function WireLayer({
  wires,
  side,
  highlighted,
  selected = EMPTY,
}: {
  wires: readonly Wire[];
  side: 'top' | 'bottom';
  highlighted: ReadonlySet<string>;
  selected?: ReadonlySet<string>;
}) {
  return (
    <g className={`layer-wires wires-${side}`}>
      {wires
        .filter((w) => w.side === side)
        // Blobs first: a wire over a blob (older layouts) stays visible on top of it.
        .sort((a, b) => Number(b.blob === true) - Number(a.blob === true))
        .map((w) => (
          <g key={w.id} className={wireClass(w, highlighted, selected)}>
            {w.blob ? (
              <BlobShape from={w.from} to={w.to} />
            ) : (
              <>
                <line x1={w.from.col} y1={w.from.row} x2={w.to.col} y2={w.to.row} />
                <circle cx={w.from.col} cy={w.from.row} r={0.16} />
                <circle cx={w.to.col} cy={w.to.row} r={0.16} />
              </>
            )}
          </g>
        ))}
    </g>
  );
}

/** CSS classes of a closed shape: its style plus an optional fixed colour. */
const shapeClass = (shape: { style?: string; color?: string }) =>
  shape.color
    ? `shape-${shape.style ?? 'body'} color-${shape.color}`
    : `shape-${shape.style ?? 'body'}`;

function Shape({ shape }: { shape: BodyShape }) {
  switch (shape.kind) {
    case 'rect':
      return (
        <rect
          className={shapeClass(shape)}
          x={shape.x}
          y={shape.y}
          width={shape.w}
          height={shape.h}
          rx={shape.r}
        />
      );
    case 'circle':
      return <circle className={shapeClass(shape)} cx={shape.cx} cy={shape.cy} r={shape.r} />;
    case 'line':
      return (
        <line className="shape-line" x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} />
      );
    case 'text':
      return (
        <text className="shape-text" x={shape.x} y={shape.y}>
          {shape.text}
        </text>
      );
  }
}

/** Body shapes have no identity of their own; their order is fixed per footprint. */
const keyedShapes = (body: readonly BodyShape[]) =>
  body.map((shape, i) => [`${shape.kind}${i}`, shape] as const);

export interface ComponentVisual {
  readonly component: ComponentInstance;
  readonly body: readonly BodyShape[];
}

/** One component: body and pads, positioned and rotated around its anchor. */
export const ComponentGraphic = memo(function ComponentGraphic({
  visual,
  selected,
  netPins,
  problem,
}: {
  visual: ComponentVisual;
  selected: boolean;
  /** Pin ids of this component that belong to the highlighted net. */
  netPins: ReadonlySet<string>;
  /** Outdated pin snapshot or unknown footprint. */
  problem: boolean;
}) {
  const { component: c, body } = visual;
  const classes = ['component', selected && 'selected', problem && 'problem']
    .filter(Boolean)
    .join(' ');
  return (
    <g
      className={classes}
      transform={`translate(${c.position.col} ${c.position.row}) rotate(${c.rotation})`}
    >
      {keyedShapes(body).map(([key, shape]) => (
        <Shape key={key} shape={shape} />
      ))}
      {c.fixed && <circle className="fixed-mark" cx={0} cy={0} r={0.5} fill="none" />}
      {c.pins.map((pin, i) => {
        const cls = netPins.has(pin.id) ? 'pad in-net' : 'pad';
        return i === 0 ? (
          <rect
            key={pin.id}
            className={cls}
            x={pin.offset.col - 0.22}
            y={pin.offset.row - 0.22}
            width={0.44}
            height={0.44}
          />
        ) : (
          <circle key={pin.id} className={cls} cx={pin.offset.col} cy={pin.offset.row} r={0.22} />
        );
      })}
    </g>
  );
});

/** Distance of a pin label from its pad into a two-row body (DIP), in grid units. */
const PIN_LABEL_INSET = 0.6;
/**
 * Distance of a pin label beside a single row of pins (TO-92, TO-220), in grid
 * units: outside the body, so it does not collide with the value text. The
 * label is aligned towards the pad, so longer names grow away from it.
 */
const PIN_LABEL_SIDE = 0.75;
/** Same, when the row is turned so that the label sits above or below the pad. */
const PIN_LABEL_SIDE_VERTICAL = 0.6;

export interface PinLabel {
  readonly pinId: string;
  /** Pin name from the part (e.g. "G", "D", "S") for single-row packages, else the pin number. */
  readonly text: string;
  /** Board position (unmirrored). */
  readonly pos: GridPos;
  /** Text alignment as seen on the unmirrored board. */
  readonly anchor: 'start' | 'middle' | 'end';
}

/**
 * Pin labels, based on the unrotated footprint and then rotated like the pins.
 * With two pin columns (DIP) the numbers sit next to each pad towards the
 * middle, i.e. inside the body; names like "OUT1" would not fit there.
 * With a single column (TO-92, TO-220) the labels sit to the left of the pads
 * and show the pin names of the recognised part (gate, drain, source …).
 */
export function pinLabels(component: ComponentInstance): PinLabel[] {
  const cols = component.pins.map((p) => p.offset.col);
  const mid = (Math.min(...cols) + Math.max(...cols)) / 2;
  const singleRow = Math.min(...cols) === Math.max(...cols);
  const partPins = singleRow ? resolvePart(component).part?.pins : undefined;
  // Board direction of "left of the pads" for a single row.
  const side = rotateOffset({ col: -1, row: 0 }, component.rotation);
  return component.pins.map((pin) => {
    const pad = addPos(component.position, rotateOffset(pin.offset, component.rotation));
    if (!singleRow) {
      const inward = Math.sign(mid - pin.offset.col) * PIN_LABEL_INSET;
      const offset = { col: pin.offset.col + inward, row: pin.offset.row };
      return {
        pinId: pin.id,
        text: pin.id,
        pos: addPos(component.position, rotateOffset(offset, component.rotation)),
        anchor: 'middle',
      };
    }
    const text = partPins?.find((p) => p.id === pin.id)?.name ?? pin.id;
    if (side.col !== 0) {
      return {
        pinId: pin.id,
        text,
        pos: { col: pad.col + side.col * PIN_LABEL_SIDE, row: pad.row },
        anchor: side.col < 0 ? 'end' : 'start',
      };
    }
    return {
      pinId: pin.id,
      text,
      pos: { col: pad.col, row: pad.row + side.row * PIN_LABEL_SIDE_VERTICAL },
      anchor: 'middle',
    };
  });
}

/** Alignment after mirroring left–right (copper-side view). */
const mirrorAnchor = (anchor: PinLabel['anchor'], mirrored: boolean): PinLabel['anchor'] =>
  !mirrored || anchor === 'middle' ? anchor : anchor === 'start' ? 'end' : 'start';

/**
 * Pin labels are shown for ICs and transistor-like packages with three or
 * more legs, where the pinout is not obvious from the body.
 */
export function showsPinNumbers(
  component: ComponentInstance,
  library: FootprintLibrary = builtinLibrary,
): boolean {
  const category = library.get(component.footprint)?.category;
  return category === 'ic' || (category === 'semiconductor' && component.pins.length >= 3);
}

/**
 * Designator and value, drawn unrotated at the centre of the pins;
 * for ICs and transistors also the pin labels, so a rotated part can be read at a glance.
 */
export function ComponentLabel({
  component,
  board,
  mirrored,
  library,
}: {
  component: ComponentInstance;
  board: Board;
  mirrored: boolean;
  library: FootprintLibrary;
}) {
  const pins = resolvePins(component).map((p) => p.pos);
  if (pins.length === 0) {
    return null;
  }
  const cols = pins.map((p) => p.col);
  const rows = pins.map((p) => p.row);
  const cx = (Math.min(...cols) + Math.max(...cols)) / 2;
  const cy = (Math.min(...rows) + Math.max(...rows)) / 2;
  const x = mirrored ? board.cols - 1 - cx : cx;
  return (
    <g className="component-label">
      <text x={x} y={cy - (component.value ? 0.22 : 0)}>
        {component.designator}
      </text>
      {component.value && (
        <text className="value" x={x} y={cy + 0.25}>
          {component.value}
        </text>
      )}
      {showsPinNumbers(component, library) &&
        pinLabels(component).map(({ pinId, text, pos, anchor }) => (
          <text
            key={pinId}
            className="pin-number"
            x={displayCol(board, mirrored, pos.col)}
            y={pos.row}
            style={{ textAnchor: mirrorAnchor(anchor, mirrored) }}
          >
            {text}
          </text>
        ))}
    </g>
  );
}

export function ConflictLayer({ conflicts }: { conflicts: readonly Conflict[] }) {
  // Off-board conflicts lie outside the drawing; the status bar still counts them.
  // Other kinds have at most one conflict per hole, so kind + hole is a stable key.
  return (
    <g className="layer-conflicts">
      {conflicts
        .filter((c) => c.kind !== 'off-board')
        .flatMap((c) =>
          c.holes.map((h) => (
            <circle
              key={`${c.kind}-${holeKey(h)}`}
              className={`conflict conflict-${c.kind}`}
              cx={h.col}
              cy={h.row}
              r={0.42}
            />
          )),
        )}
    </g>
  );
}
