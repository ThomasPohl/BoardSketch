import type { Board, Rect } from '@board-sketch/core';
import { type Camera, MAX_ZOOM, MIN_ZOOM } from '../store/uiStore';
import { MARGIN } from './layers';

export interface ViewBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** View box showing the whole board with its labels. */
export function fitViewBox(board: Board): ViewBox {
  return {
    x: -MARGIN,
    y: -MARGIN,
    w: board.cols - 1 + 2 * MARGIN,
    h: board.rows - 1 + 2 * MARGIN,
  };
}

export function viewBoxFor(board: Board, camera: Camera | null): ViewBox {
  const fit = fitViewBox(board);
  if (!camera) {
    return fit;
  }
  const w = fit.w / camera.zoom;
  const h = fit.h / camera.zoom;
  return { x: camera.cx - w / 2, y: camera.cy - h / 2, w, h };
}

export function cameraOf(board: Board, camera: Camera | null): Camera {
  if (camera) {
    return camera;
  }
  const fit = fitViewBox(board);
  return { zoom: 1, cx: fit.x + fit.w / 2, cy: fit.y + fit.h / 2 };
}

/** Zooms by `factor` keeping the drawing point (px, py) under the pointer. */
export function zoomAt(
  board: Board,
  camera: Camera | null,
  factor: number,
  px: number,
  py: number,
): Camera {
  const c = cameraOf(board, camera);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * factor));
  const k = c.zoom / zoom;
  return { zoom, cx: px + (c.cx - px) * k, cy: py + (c.cy - py) * k };
}

export function panBy(board: Board, camera: Camera | null, dx: number, dy: number): Camera {
  const c = cameraOf(board, camera);
  return { ...c, cx: c.cx - dx, cy: c.cy - dy };
}

/**
 * Camera that shows an area of the board (grid units): unchanged if the area is
 * already completely visible, otherwise centred on it at the same zoom, or zoomed
 * out just enough if it does not fit. In the copper-side view the board is
 * mirrored left–right, so the area is mirrored too.
 */
export function revealRect(
  board: Board,
  camera: Camera | null,
  rect: Rect,
  mirrored: boolean,
): Camera | null {
  const minX = mirrored ? board.cols - 1 - rect.maxX : rect.minX;
  const maxX = mirrored ? board.cols - 1 - rect.minX : rect.maxX;
  const view = viewBoxFor(board, camera);
  if (
    minX >= view.x &&
    maxX <= view.x + view.w &&
    rect.minY >= view.y &&
    rect.maxY <= view.y + view.h
  ) {
    return camera;
  }
  const c = cameraOf(board, camera);
  const fit = fitViewBox(board);
  // Largest zoom (≤ the current one) at which the area fits.
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(c.zoom, fit.w / (maxX - minX), fit.h / (rect.maxY - rect.minY)),
  );
  return { zoom, cx: (minX + maxX) / 2, cy: (rect.minY + rect.maxY) / 2 };
}
