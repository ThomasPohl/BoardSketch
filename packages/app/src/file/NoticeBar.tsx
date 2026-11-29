import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { fileStore, type Notice, useFileStore } from './fileStore';

/** Notices that only confirm something disappear on their own; problems stay. */
const AUTO_HIDE_MS = 5000;
const isProblem = (n: Notice) =>
  n.kind === 'file-error' ||
  n.kind === 'read-error' ||
  n.kind === 'autosave-failed' ||
  (n.kind === 'link-copied' && n.long);

export function NoticeBar() {
  const { t } = useTranslation();
  const notice = useFileStore((s) => s.notice);

  useEffect(() => {
    if (!notice || isProblem(notice)) {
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
    case 'read-error':
      text = t('notice.readError', { name: notice.name });
      break;
    case 'autosave-failed':
      text = t('notice.autosaveFailed');
      break;
    case 'link-copied':
      text = notice.long ? t('notice.linkCopiedLong') : t('notice.linkCopied');
      break;
    case 'link-opened':
      text = t('notice.linkOpened', { name: notice.name });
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
