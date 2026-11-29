import type { SchematicRect } from '@board-sketch/core';
import { type Camera, MAX_ZOOM, MIN_ZOOM, uiStore } from '../store/uiStore';

/** Visible area of the schematic; `null` camera = whole schematic. */
export function schematicViewBox(bounds: SchematicRect, camera: Camera | null): SchematicRect {
  if (!camera) {
    return bounds;
  }
  const w = bounds.w / camera.zoom;
  const h = bounds.h / camera.zoom;
  return { x: camera.cx - w / 2, y: camera.cy - h / 2, w, h };
}

function current(bounds: SchematicRect): Camera {
  return (
    uiStore.getState().schematicCamera ?? {
      zoom: 1,
      cx: bounds.x + bounds.w / 2,
      cy: bounds.y + bounds.h / 2,
    }
  );
}

/** Zooms by `factor`, keeping the point (px, py) in place (default: the centre). */
export function zoomSchematic(bounds: SchematicRect, factor: number, px?: number, py?: number) {
  const c = current(bounds);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * factor));
  const k = c.zoom / zoom;
  const x = px ?? c.cx;
  const y = py ?? c.cy;
  uiStore.getState().setSchematicCamera({ zoom, cx: x + (c.cx - x) * k, cy: y + (c.cy - y) * k });
}

/** Moves the drawing by (dx, dy) schematic units. */
export function panSchematic(bounds: SchematicRect, dx: number, dy: number) {
  const c = current(bounds);
  uiStore.getState().setSchematicCamera({ ...c, cx: c.cx - dx, cy: c.cy - dy });
}
