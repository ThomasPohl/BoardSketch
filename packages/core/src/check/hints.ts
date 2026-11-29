/** Also used as translation key (`check.<kind>`). */
export type LayoutHintKind =
  | 'ic-rows-shorted'
  | 'pin-shorted-to-itself'
  | 'ic-possibly-rotated'
  | 'bodies-overlap'
  | 'redundant-cut'
  | 'redundant-wire';

/** `warning`: probably a mistake; `info`: works, but could be simplified. */
export type LayoutHintLevel = 'warning' | 'info';

export const HINT_LEVEL: Readonly<Record<LayoutHintKind, LayoutHintLevel>> = {
  'ic-rows-shorted': 'warning',
  'pin-shorted-to-itself': 'warning',
  'ic-possibly-rotated': 'warning',
  'bodies-overlap': 'warning',
  'redundant-cut': 'info',
  'redundant-wire': 'info',
};

/** A finding of the layout checks; only codes and ids, texts live in the app. */
export interface LayoutHint {
  readonly kind: LayoutHintKind;
  /** Affected component, if any. */
  readonly componentId?: string;
  /** Affected pins of that component. */
  readonly pinIds?: readonly string[];
  /** Second part of a pair, e.g. for overlapping bodies. */
  readonly otherComponentId?: string;
  readonly wireId?: string;
  readonly cutId?: string;
}
