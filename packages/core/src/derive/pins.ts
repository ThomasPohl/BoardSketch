import type { ComponentInstance } from '../model/document';
import { addPos, type GridPos, rotateOffset } from '../model/grid';

export interface ResolvedPin {
  readonly componentId: string;
  readonly pinId: string;
  /** Absolute board position. */
  readonly pos: GridPos;
}

/**
 * Pairs of pin positions connected inside a part (pins with the same
 * `internal` group): the first pin of each group with each other one.
 */
export function internalLinks(component: ComponentInstance): [GridPos, GridPos][] {
  const first = new Map<string, GridPos>();
  const links: [GridPos, GridPos][] = [];
  for (const pin of component.pins) {
    if (pin.internal === undefined) {
      continue;
    }
    const pos = addPos(component.position, rotateOffset(pin.offset, component.rotation));
    const anchor = first.get(pin.internal);
    if (anchor) {
      links.push([anchor, pos]);
    } else {
      first.set(pin.internal, pos);
    }
  }
  return links;
}

/** Absolute pin positions of a component (snapshot pins, rotated around the anchor). */
export function resolvePins(component: ComponentInstance): ResolvedPin[] {
  return component.pins.map((pin) => ({
    componentId: component.id,
    pinId: pin.id,
    pos: addPos(component.position, rotateOffset(pin.offset, component.rotation)),
  }));
}
