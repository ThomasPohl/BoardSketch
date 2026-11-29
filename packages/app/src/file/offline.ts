import { fileStore } from './fileStore';

/*
 * Installable offline app: registers the service worker (production builds
 * only), offers a reload when a new version has been downloaded, and opens
 * files passed by the operating system ("Open with BoardSketch").
 */

let waiting: ServiceWorker | null = null;

/** Activates the downloaded version and reloads the page. */
export function reloadToUpdate() {
  if (!waiting) {
    window.location.reload();
    return;
  }
  const reload = () => window.location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  waiting.postMessage('skip-waiting');
}

function offerUpdate(worker: ServiceWorker) {
  waiting = worker;
  fileStore.getState().setNotice({ kind: 'update-available' });
}

/** Registers the service worker; a no-op in development and in old browsers. */
export async function registerServiceWorker(baseUrl: string): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    return;
  }
  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl });
  } catch {
    return;
  }
  // A worker that is already waiting was downloaded during an earlier visit.
  if (registration.waiting && navigator.serviceWorker.controller) {
    offerUpdate(registration.waiting);
  }
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      // Without a controller this is the first install, not an update.
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        offerUpdate(worker);
      }
    });
  });
}

/** Minimal typing of the File Handling API (Chromium). */
interface LaunchParams {
  readonly files: readonly FileSystemFileHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** Opens a file that the installed app was launched with. */
export function handleLaunchedFiles(open: (file: File) => void): void {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => {
    const handle = params.files[0];
    if (handle) {
      void handle.getFile().then(open);
    }
  });
}
