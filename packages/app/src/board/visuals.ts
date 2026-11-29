import { type BodyShape, builtinLibrary, type ComponentInstance } from '@board-sketch/core';
import type { ComponentVisual } from './layers';

/**
 * Body graphics per component instance, including value marks such as resistor
 * colour bands; instances are immutable, so this cache stays valid.
 */
const visualCache = new WeakMap<ComponentInstance, ComponentVisual>();

export function visualOf(component: ComponentInstance): ComponentVisual {
  let visual = visualCache.get(component);
  if (!visual) {
    const def = builtinLibrary.get(component.footprint);
    const body = def
      ? [
          ...def.build(component.params).body,
          ...(def.valueMarks?.(component.params, component.value) ?? []),
        ]
      : fallbackBody(component);
    visual = { component, body };
    visualCache.set(component, visual);
  }
  return visual;
}

/** Outline around the pins for components whose footprint is unknown. */
function fallbackBody(component: ComponentInstance): BodyShape[] {
  const cols = component.pins.map((p) => p.offset.col);
  const rows = component.pins.map((p) => p.offset.row);
  if (cols.length === 0) {
    return [];
  }
  const x = Math.min(...cols) - 0.5;
  const y = Math.min(...rows) - 0.5;
  return [
    {
      kind: 'rect',
      x,
      y,
      w: Math.max(...cols) - x + 0.5,
      h: Math.max(...rows) - y + 0.5,
      style: 'outline',
    },
  ];
}
