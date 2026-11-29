import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hasContent } from '../file/autosave';
import { MAX_PROJECT_NAME, projectName, renameProject } from '../file/fileActions';
import { useFileStore } from '../file/fileStore';
import { useDocument } from '../store/documentStore';

/**
 * Project name with a marker for unsaved changes; also used as the window title.
 * A click turns it into a text field to rename the project (Enter or leaving the
 * field applies, Escape cancels).
 */
export function FileName() {
  const { t } = useTranslation();
  const fileName = useFileStore((s) => s.fileName);
  const title = useFileStore((s) => s.title);
  const saved = useFileStore((s) => s.savedDocument);
  const doc = useDocument();
  const current = projectName({ title, fileName });
  const name = current ?? t('file.untitled');
  const dirty = saved !== doc && hasContent(doc);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Some browsers fire blur when the field is removed; apply or cancel only once.
  const finished = useRef(false);

  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${name} – BoardSketch`;
  }, [name, dirty]);

  useEffect(() => {
    if (editing) {
      finished.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const finish = (value: string | null) => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    if (value !== null) {
      renameProject(value);
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="file-name-input"
        aria-label={t('file.name')}
        defaultValue={current ?? ''}
        placeholder={t('file.untitled')}
        maxLength={MAX_PROJECT_NAME}
        onBlur={(e) => finish(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            finish(e.currentTarget.value);
          } else if (e.key === 'Escape') {
            finish(null);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className="file-name"
      title={dirty ? `${t('file.unsaved')}. ${t('file.renameHint')}` : t('file.renameHint')}
      onClick={() => setEditing(true)}
    >
      {name}
      {dirty && <span className="dirty"> •</span>}
    </button>
  );
}
