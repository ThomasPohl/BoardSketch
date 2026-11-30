import {
  type Board,
  type BoardDocument,
  builtinLibrary,
  colLabel,
  holeLabel,
  insertLine,
  type LineAxis,
  type LineEditResult,
  removeLine,
  rowLabel,
  type Selection,
} from '@board-sketch/core';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileStore } from '../file/fileStore';
import { documentStore } from '../store/documentStore';
import { uiStore } from '../store/uiStore';
import { displayCol, MARGIN, range } from './layers';

/*
 * Inserting and deleting columns and rows from the coordinate labels.
 *
 * Between two labels a "+" inserts a line there, on a label a "×" deletes
 * it. With a mouse the buttons show on hover and act on click; on touch the
 * first tap shows them and a second tap acts. If a deletion drops parts or
 * wires, the board asks first (`LineRemoveDialog`).
 */

/** `insert`: index of the new line (0 … size); `remove`: index of the line. */
export interface LineAction {
  readonly kind: 'insert' | 'remove';
  readonly axis: LineAxis;
  readonly index: number;
}

/** A deletion that drops parts or wires and waits for the user's answer. */
export interface PendingRemoval extends LineAction {
  readonly kind: 'remove';
  readonly removed: Selection;
}

const keyOf = (a: LineAction) => `${a.kind}:${a.axis}:${a.index}`;
const sameAction = (a: LineAction | null, b: LineAction) => a !== null && keyOf(a) === keyOf(b);

function run(doc: BoardDocument, a: LineAction): LineEditResult {
  return a.kind === 'insert'
    ? insertLine(doc, a.axis, a.index, builtinLibrary)
    : removeLine(doc, a.axis, a.index, builtinLibrary);
}

/** Applies the action as one undo step. Hover and pinned net refer to holes that move. */
function commit(a: LineAction) {
  documentStore.getState().apply((d) => {
    const r = run(d, a);
    return r.ok ? r.doc : d;
  });
  const ui = uiStore.getState();
  ui.setPinned(null);
  ui.setHover(null);
}

/** Runs an action from the board: blocked → notice, drops items → ask, else apply. */
function request(a: LineAction, ask: (p: PendingRemoval) => void) {
  const doc = documentStore.getState().history.present;
  const r = run(doc, a);
  if (!r.ok) {
    const byId = new Map(doc.components.map((c) => [c.id, c.designator]));
    fileStore.getState().setNotice({
      kind: 'line-blocked',
      reason: r.reason,
      parts: r.components.map((id) => byId.get(id) ?? id),
    });
    return;
  }
  if (a.kind === 'remove' && (r.removed.components.length > 0 || r.removed.wires.length > 0)) {
    ask({ ...a, kind: 'remove', removed: r.removed });
    return;
  }
  commit(a);
}

const lineLabel = (axis: LineAxis, index: number) =>
  axis === 'col' ? colLabel(index) : rowLabel(index);

/** Buttons and hit areas along the column and row labels (inside the board's SVG). */
export function LineControls({
  board,
  mirrored,
  onAsk,
}: {
  board: Board;
  mirrored: boolean;
  onAsk: (p: PendingRemoval) => void;
}) {
  const { t } = useTranslation();
  const { cols, rows } = board;
  // The shown button belongs to a board size: after an edit it would point elsewhere.
  const size = `${cols}x${rows}`;
  const [shown, setShown] = useState<{ action: LineAction; size: string } | null>(null);
  const active = shown?.size === size ? shown.action : null;
  const setActive = (action: LineAction | null) => setShown(action && { action, size });

  const label = (a: LineAction) => {
    const size = a.axis === 'col' ? cols : rows;
    const name = (i: number) => lineLabel(a.axis, i);
    const prefix = a.axis === 'col' ? 'board.line.col' : 'board.line.row';
    if (a.kind === 'remove') {
      return t(`${prefix}.remove`, { a: name(a.index) });
    }
    if (a.index === 0) {
      return t(`${prefix}.insertFirst`, { a: name(0) });
    }
    if (a.index === size) {
      return t(`${prefix}.insertLast`, { a: name(size - 1) });
    }
    return t(`${prefix}.insertBetween`, { a: name(a.index - 1), b: name(a.index) });
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    // Keep the board's tools (selection band, placing, cutting) out of it.
    e.stopPropagation();
  };
  const onRelease = (a: LineAction, pointerType: string) => {
    if (pointerType !== 'mouse' && !sameAction(active, a)) {
      // Touch and pen: the first tap shows what would happen.
      setActive(a);
      return;
    }
    setActive(null);
    request(a, onAsk);
  };

  /** Drawn x of a gap in front of column `g` (between g - 1 and g). */
  const gapX = (g: number) =>
    (displayCol(board, mirrored, g - 1) + displayCol(board, mirrored, g)) / 2;
  const colY = -0.9;
  const rowX = mirrored ? cols - 1 + 0.9 : -0.9;
  const rowBand = mirrored
    ? { x: cols - 1 + 0.5, w: MARGIN - 0.5 }
    : { x: -MARGIN, w: MARGIN - 0.5 };
  const colBand = { y: -MARGIN, h: MARGIN - 0.5 };

  // Pointer shortcuts along the labels, not in the tab order (that would add
  // two stops per column and row). Everything they do can be undone.
  const zone = (a: LineAction, x: number, y: number, w: number, h: number) => (
    <rect
      key={keyOf(a)}
      className="line-zone"
      x={x}
      y={y}
      width={w}
      height={h}
      onPointerDown={onPointerDown}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(a)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
      onPointerUp={(e) => {
        e.stopPropagation();
        onRelease(a, e.pointerType);
      }}
    >
      <title>{label(a)}</title>
    </rect>
  );

  const zones = [
    ...range(cols).map((c) =>
      zone(
        { kind: 'remove', axis: 'col', index: c },
        displayCol(board, mirrored, c) - 0.25,
        colBand.y,
        0.5,
        colBand.h,
      ),
    ),
    ...range(cols + 1).map((g) =>
      zone({ kind: 'insert', axis: 'col', index: g }, gapX(g) - 0.25, colBand.y, 0.5, colBand.h),
    ),
    ...range(rows).map((r) =>
      zone({ kind: 'remove', axis: 'row', index: r }, rowBand.x, r - 0.25, rowBand.w, 0.5),
    ),
    ...range(rows + 1).map((g) =>
      zone({ kind: 'insert', axis: 'row', index: g }, rowBand.x, g - 0.75, rowBand.w, 0.5),
    ),
  ];

  let marker = null;
  if (active) {
    const { kind, axis, index } = active;
    const insert = kind === 'insert';
    const cx = axis === 'col' ? (insert ? gapX(index) : displayCol(board, mirrored, index)) : rowX;
    const cy = axis === 'row' ? (insert ? index - 0.5 : index) : colY;
    const guide =
      axis === 'col' ? (
        insert ? (
          <line className="line-guide" x1={cx} y1={-0.55} x2={cx} y2={rows - 0.45} />
        ) : (
          <rect className="line-doomed" x={cx - 0.45} y={-0.45} width={0.9} height={rows - 0.1} />
        )
      ) : insert ? (
        <line className="line-guide" x1={-0.55} y1={cy} x2={cols - 0.45} y2={cy} />
      ) : (
        <rect className="line-doomed" x={-0.45} y={cy - 0.45} width={cols - 0.1} height={0.9} />
      );
    marker = (
      <g className={`line-marker line-marker-${kind}`}>
        {guide}
        <circle className="line-button" cx={cx} cy={cy} r={0.24} />
        <path
          className="line-symbol"
          d={`M${cx - 0.11} ${cy}h0.22M${cx} ${cy - 0.11}v0.22`}
          transform={insert ? undefined : `rotate(45 ${cx} ${cy})`}
        />
      </g>
    );
  }

  return (
    <g className="layer-line-controls">
      {marker}
      {zones}
    </g>
  );
}

/** Asks before a deletion drops parts or wires. */
export function LineRemoveDialog({
  pending,
  doc,
  onClose,
}: {
  pending: PendingRemoval;
  doc: BoardDocument;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const parts = doc.components
    .filter((c) => pending.removed.components.includes(c.id))
    .map((c) => (c.value ? `${c.designator} (${c.value})` : c.designator));
  const wires = doc.wires
    .filter((w) => pending.removed.wires.includes(w.id))
    .map((w) => t('board.line.wire', { from: holeLabel(w.from), to: holeLabel(w.to) }));
  const prefix = pending.axis === 'col' ? 'board.line.col' : 'board.line.row';

  return (
    <dialog
      ref={dialogRef}
      className="line-remove"
      aria-labelledby="line-remove-title"
      onClose={() => {
        if (confirmed.current) {
          commit(pending);
        }
        onClose();
      }}
    >
      <h2 id="line-remove-title">
        {t(`${prefix}.confirmTitle`, { a: lineLabel(pending.axis, pending.index) })}
      </h2>
      <p>{t('board.line.confirmText')}</p>
      <ul>
        {[...parts, ...wires].map((text, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static list, two wires may read the same
          <li key={i}>{text}</li>
        ))}
      </ul>
      <p className="hint">{t(`${prefix}.confirmHint`)}</p>
      <div className="actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t('board.line.cancel')}
        </button>
        <button
          type="button"
          className="danger"
          onClick={() => {
            confirmed.current = true;
            dialogRef.current?.close();
          }}
        >
          {t('board.line.confirm')}
        </button>
      </div>
    </dialog>
  );
}
