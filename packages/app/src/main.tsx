import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createDemoBoard } from './demo/demoBoard';
import { openFile, openSharedLink, restoreSession, startAutosave } from './file/fileActions';
import { handleLaunchedFiles, registerServiceWorker } from './file/offline';
import i18n from './i18n';
import { persistUiSettings } from './store/uiSettings';
import './styles.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Root element #root not found');
}

/** `localStorage` can be missing or throw on access (privacy settings, sandboxed frames). */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Continue where the user left off; first-time visitors see the example layout.
const storage = browserStorage();
restoreSession(storage, createDemoBoard);
if (storage) {
  startAutosave(storage);
  persistUiSettings(storage);
}
// A share link (#doc=…) opens as an unsaved copy; unsaved work is never replaced without asking.
void openSharedLink(
  window.location.hash,
  () => window.confirm(i18n.t('share.confirmReplace')),
  i18n.t('share.linkName'),
);

// Offline app: only for the production build, the dev server serves changing modules.
if (import.meta.env.PROD) {
  void registerServiceWorker(import.meta.env.BASE_URL);
}
// "Open with BoardSketch" from the file manager (installed app, Chromium).
const confirmDiscard = () => window.confirm(i18n.t('file.confirmDiscard'));
handleLaunchedFiles((file) => void openFile(file, confirmDiscard));

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
