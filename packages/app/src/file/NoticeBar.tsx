import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { fileStore, type Notice, useFileStore } from './fileStore';
import { reloadToUpdate } from './offline';

/** Notices that only confirm something disappear on their own; problems stay. */
const AUTO_HIDE_MS = 5000;
const isProblem = (n: Notice) =>
  n.kind === 'file-error' ||
  n.kind === 'read-error' ||
  n.kind === 'write-error' ||
  n.kind === 'autosave-failed' ||
  n.kind === 'netlist-error' ||
  (n.kind === 'link-copied' && n.long);
/** Notices that wait for the user, without being a problem. */
const isPersistent = (n: Notice) => isProblem(n) || n.kind === 'update-available';

export function NoticeBar() {
  const { t } = useTranslation();
  const notice = useFileStore((s) => s.notice);

  useEffect(() => {
    if (!notice || isPersistent(notice)) {
      return;
    }
    const timer = setTimeout(() => {
      if (fileStore.getState().notice === notice) {
        fileStore.getState().setNotice(null);
      }
    }, AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) {
    return null;
  }

  let text: string;
  switch (notice.kind) {
    case 'restored':
      text = t('notice.restored');
      break;
    case 'opened':
      text = t('notice.opened', { name: notice.name });
      break;
    case 'saved':
      text = t('notice.saved', { name: notice.name });
      break;
    case 'written':
      text = t('notice.written', { name: notice.name });
      break;
    case 'write-error':
      text = t('notice.writeError', { name: notice.name });
      break;
    case 'read-error':
      text = t('notice.readError', { name: notice.name });
      break;
    case 'autosave-failed':
      text = t('notice.autosaveFailed');
      break;
    case 'netlist-imported':
      text = t('notice.netlistImported', { name: notice.name });
      break;
    case 'netlist-error':
      text = t('notice.netlistError', { name: notice.name });
      break;
    case 'update-available':
      text = t('notice.updateAvailable');
      break;
    case 'link-copied':
      text = notice.long ? t('notice.linkCopiedLong') : t('notice.linkCopied');
      break;
    case 'link-opened':
      text = t('notice.linkOpened', { name: notice.name });
      break;
    case 'line-blocked':
      text =
        notice.reason === 'board-size'
          ? t('notice.lineBlocked.boardSize')
          : t('notice.lineBlocked.fixedSpacing', {
              count: notice.parts.length,
              parts: notice.parts.join(', '),
            });
      break;
    case 'file-error': {
      const { error } = notice;
      text = t(`notice.fileError.${error.kind}`, {
        name: notice.name,
        version: error.kind === 'newer-version' ? error.version : '',
        path: error.kind === 'invalid' ? error.path : '',
      });
      break;
    }
  }

  return (
    <div className={`notice${isProblem(notice) ? ' notice-problem' : ''}`} role="status">
      <span>{text}</span>
      {notice.kind === 'update-available' && (
        <button type="button" onClick={reloadToUpdate}>
          {t('notice.reload')}
        </button>
      )}
      <button
        type="button"
        className="notice-close"
        aria-label={t('notice.dismiss')}
        title={t('notice.dismiss')}
        onClick={() => fileStore.getState().setNotice(null)}
      >
        ×
      </button>
    </div>
  );
}
