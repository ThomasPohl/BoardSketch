import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { openFile, pickAndOpenFile, saveFile, saveFileAs } from '../file/fileActions';

/**
 * Open and save, including dropping a file on the window. The keys (Ctrl+O,
 * Ctrl+S, Ctrl+Shift+S) are in the shortcut table. Render `input`: it is the
 * file input used where the browser has no file picker.
 */
export function useFileCommands() {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const confirmDiscard = () => window.confirm(t('file.confirmDiscard'));
  const save = () => void saveFile(t('file.defaultName'));
  const saveAs = () => void saveFileAs(t('file.defaultName'));
  const open = () => {
    void pickAndOpenFile(confirmDiscard).then((picked) => {
      if (!picked) {
        inputRef.current?.click();
      }
    });
  };

  // The handler changes with the language; keep the listeners stable and read the latest one.
  const latest = useRef(confirmDiscard);
  latest.current = confirmDiscard;

  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) {
        e.preventDefault();
        setDropping(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) {
        setDropping(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      setDropping(false);
      const file = e.dataTransfer?.files[0];
      if (file) {
        e.preventDefault();
        void openFile(file, latest.current);
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept=".json,application/json"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) {
          void openFile(file, confirmDiscard);
        }
      }}
    />
  );
  return { save, saveAs, open, confirmDiscard, input, dropping };
}
