/*
 * Placement of the variant preview in the optimize dialog, kept free of DOM so it can be tested.
 */

/** Distance kept to the window edges, in pixels. */
export const PREVIEW_MARGIN = 8;
/** Gap between the dialog and the preview, in pixels. */
const PREVIEW_GAP = 12;
/** The preview starts a little above the row that was pointed at. */
const PREVIEW_LIFT = 20;

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/**
 * Left edge and width of the preview: right of the dialog if it fits there, else left of it,
 * else as far left as the window allows (it may then cover the dialog).
 */
export function previewColumn(
  dialog: Box,
  preferredWidth: number,
  viewportWidth: number,
): { readonly left: number; readonly width: number } {
  const width = Math.max(0, Math.min(preferredWidth, viewportWidth - 2 * PREVIEW_MARGIN));
  const right = dialog.right + PREVIEW_GAP;
  if (right + width <= viewportWidth - PREVIEW_MARGIN) {
    return { left: right, width };
  }
  return { left: Math.max(PREVIEW_MARGIN, dialog.left - PREVIEW_GAP - width), width };
}

/**
 * Top edge of the preview: next to the row it belongs to, but moved up as far as needed for
 * its whole height to stay inside the window. A preview taller than the window starts at the
 * top margin (its CSS limits the height so that this does not happen).
 */
export function previewTop(rowTop: number, height: number, viewportHeight: number): number {
  const lowest = viewportHeight - PREVIEW_MARGIN - height;
  return Math.max(PREVIEW_MARGIN, Math.min(rowTop - PREVIEW_LIFT, lowest));
}
