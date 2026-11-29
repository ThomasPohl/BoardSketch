import type { ComponentInstance } from '../model/document';
import { addPos, type GridPos, rotateOffset } from '../model/grid';

export interface ResolvedPin {
  readonly componentId: string;
  readonly pinId: string;
  /** Absolute board position. */
  readonly pos: GridPos;
}

/** Absolute pin positions of a component (snapshot pins, rotated around the anchor). */
export function resolvePins(component: ComponentInstance): ResolvedPin[] {
  return component.pins.map((pin) => ({
    componentId: component.id,
    pinId: pin.id,
    pos: addPos(component.position, rotateOffset(pin.offset, component.rotation)),
  }));
}
