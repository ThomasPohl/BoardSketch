import {
  type Board,
  colLabel,
  type GridPos,
  holeKey,
  rowLabel,
  type Side,
  samePos,
} from '@board-sketch/core';
import { memo, type PointerEvent, type ReactNode, useCallback, useRef } from 'react';

/** Space around the hole grid for labels, in grid units. */
const MARGIN = 1.2;
const HOLE_RADIUS = 0.17;
const STRIP_HALF_WIDTH = 0.4;

/** [0, 1, …, n - 1] */
function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

interface Props {
  board: Board;
  /** `bottom` shows the copper side, mirrored left–right. */
  view: Side;
  /** Accessible title of the drawing. */
  title: string;
  hover: GridPos | null;
  onHoverChange: (pos: GridPos | null) => void;
}

/**
 * Renders the board in layers:
 * static (strips, holes, labels) – memoised, only re-rendered when the board changes;
 * overlay (hover, later: net highlight, selection, conflicts).
 */
export function BoardView({ board, view, title, hover, onHoverChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const mirrored = view === 'bottom';
  const toDisplayCol = (col: number) => (mirrored ? board.cols - 1 - col : col);

  const handlePointerMove = useCallback(
    (e: PointerEvent<SVGSVGElement>) => {
      const ctm = svgRef.current?.getScreenCTM();
      if (!ctm) {
        return;
      }
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const displayCol = Math.round(p.x);
      const row = Math.round(p.y);
      const col = mirrored ? board.cols - 1 - displayCol : displayCol;
      const inside = col >= 0 && col < board.cols && row >= 0 && row < board.rows;
      const next = inside ? { col, row } : null;
      if (next === hover || (next && hover && samePos(next, hover))) {
        return;
      }
      onHoverChange(next);
    },
    [board, mirrored, hover, onHoverChange],
  );

  const viewBox = [-MARGIN, -MARGIN, board.cols - 1 + 2 * MARGIN, board.rows - 1 + 2 * MARGIN];

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={viewBox.join(' ')}
      role="img"
      onPointerMove={handlePointerMove}
      onPointerLeave={() => onHoverChange(null)}
    >
      <title>{title}</title>
      <StaticLayer board={board} mirrored={mirrored} />
      <g className="layer-overlay">
        {hover && (
          <circle
            className="hole-hover"
            cx={toDisplayCol(hover.col)}
            cy={hover.row}
            r={HOLE_RADIUS * 2}
          />
        )}
      </g>
    </svg>
  );
}

const StaticLayer = memo(function StaticLayer({
  board,
  mirrored,
}: {
  board: Board;
  mirrored: boolean;
}) {
  const { cols, rows, stripDirection } = board;
  const toDisplayCol = (col: number) => (mirrored ? cols - 1 - col : col);

  const strips =
    stripDirection === 'horizontal'
      ? range(rows).map((row) => (
          <rect
            key={`s${row}`}
            className="strip"
            x={-STRIP_HALF_WIDTH}
            y={row - STRIP_HALF_WIDTH}
            width={cols - 1 + 2 * STRIP_HALF_WIDTH}
            height={2 * STRIP_HALF_WIDTH}
          />
        ))
      : range(cols).map((col) => (
          <rect
            key={`s${col}`}
            className="strip"
            x={toDisplayCol(col) - STRIP_HALF_WIDTH}
            y={-STRIP_HALF_WIDTH}
            width={2 * STRIP_HALF_WIDTH}
            height={rows - 1 + 2 * STRIP_HALF_WIDTH}
          />
        ));

  const holes: ReactNode[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      holes.push(
        <circle
          key={holeKey({ col, row })}
          className="hole"
          cx={toDisplayCol(col)}
          cy={row}
          r={HOLE_RADIUS}
        />,
      );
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
      <g className={mirrored ? 'strips strips-copper' : 'strips'}>{strips}</g>
      <g className="holes">{holes}</g>
      <g className="labels">
        {range(cols).map((col) => (
          <text key={`c${col}`} x={toDisplayCol(col)} y={-0.9}>
            {colLabel(col)}
          </text>
        ))}
        {range(rows).map((row) => (
          <text key={`r${row}`} x={mirrored ? cols - 0.1 : -0.9} y={row}>
            {rowLabel(row)}
          </text>
        ))}
      </g>
    </g>
  );
});
