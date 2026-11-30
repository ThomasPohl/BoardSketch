import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { shortcutHelp } from '../commands/shortcuts';
import { uiStore } from '../store/uiStore';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

/** Overview of the keyboard shortcuts (?), in the order of the README table. */
export function ShortcutHelpDialog() {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => uiStore.getState().setShortcutHelp(false);
  const mod = IS_MAC ? '⌘' : t('shortcuts.ctrl');

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="shortcut-help"
      aria-labelledby="shortcut-help-title"
      onClose={close}
    >
      <header>
        <h2 id="shortcut-help-title">{t('shortcuts.title')}</h2>
        <button type="button" className="close" aria-label={t('shortcuts.close')} onClick={close}>
          ×
        </button>
      </header>
      <table>
        <thead>
          <tr>
            <th scope="col">{t('shortcuts.key')}</th>
            <th scope="col">{t('shortcuts.action')}</th>
          </tr>
        </thead>
        <tbody>
          {shortcutHelp().map(({ id }) => (
            <tr key={id}>
              <td>
                <kbd>{t(`shortcuts.row.${id}.keys`, { mod })}</kbd>
              </td>
              <td>{t(`shortcuts.row.${id}.action`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </dialog>
  );
}
