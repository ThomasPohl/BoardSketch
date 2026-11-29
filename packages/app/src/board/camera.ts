import type { Board } from '@board-sketch/core';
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
