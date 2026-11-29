/** Whether keys go to a text field (where letters must not trigger board shortcuts). */
export const isTextInput = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Board shortcuts must not act behind a modal dialog such as the shopping list. */
export const isModalOpen = () => document.querySelector('dialog[open]') !== null;
