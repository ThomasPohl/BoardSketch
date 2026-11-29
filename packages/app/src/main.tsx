import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createDemoBoard } from './demo/demoBoard';
import { restoreSession, startAutosave } from './file/fileActions';
import { persistUiSettings } from './store/uiSettings';
import './i18n';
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

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
