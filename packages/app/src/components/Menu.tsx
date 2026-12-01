import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ariaKeyShortcut, type KeyCombo, keyLabel } from '../commands/keyLabel';

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
  readonly title?: string;
  /** Keyboard shortcut, shown right-aligned next to the label. */
  readonly shortcut?: KeyCombo;
  /** Draws a separator line above the item. */
  readonly separated?: boolean;
}

const ITEM_SELECTOR = '.menu-list > button:not(:disabled)';

/**
 * A button that drops down a short list of commands (disclosure pattern).
 * Closes on selection, on a click outside and on Escape; the arrow keys move
 * between the items, and the board shortcuts do not see those keys.
 */
export function Menu({
  label,
  title,
  icon,
  items,
  align = 'start',
}: {
  label: string;
  title?: string;
  /** Drawn before the label of the button. */
  icon?: ReactNode;
  items: readonly MenuItem[];
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const element = root.current;
    const onPointerDown = (e: PointerEvent) => {
      if (element && e.target instanceof Node && !element.contains(e.target)) {
        setOpen(false);
      }
    };
    // Capture phase on the document runs before the board shortcuts on window.
    const onKeyDown = (e: KeyboardEvent) => {
      if (!element || !(e.target instanceof Node) || !element.contains(e.target)) {
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const list = [...element.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR)];
        const current = list.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const next = current < 0 ? (step > 0 ? 0 : list.length - 1) : current + step;
        list[(next + list.length) % list.length]?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={open ? 'menu-button active' : 'menu-button'}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        title={title}
        onClick={() => setOpen(!open)}
      >
        {icon}
        {label}
        <span className="caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div id={listId} className={`menu-list menu-${align}`}>
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.separated && <hr />}
              <button
                type="button"
                title={item.title}
                aria-keyshortcuts={item.shortcut ? ariaKeyShortcut(item.shortcut) : undefined}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && (
                  <span className="shortcut" aria-hidden="true">
                    {keyLabel(item.shortcut)}
                  </span>
                )}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
