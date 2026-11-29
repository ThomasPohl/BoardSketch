import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Files in `public/` that the offline app needs. */
const PUBLIC_FILES = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

/**
 * Emits the service worker (`sw/sw.js`) with the list of all built files and
 * a version hash, so the offline cache always matches the deployed build.
 * Kept here instead of a PWA plugin to avoid extra dependencies.
 */
function serviceWorker(): Plugin {
  return {
    name: 'boardsketch-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      // Built files have content hashes in their names, so the names identify the build.
      const files = [...Object.keys(bundle), ...PUBLIC_FILES].sort();
      const hash = createHash('sha256').update(files.join('\n'));
      const version = hash.digest('hex').slice(0, 12);
      const template = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8');
      const versioned = template.replace('__VERSION__', version);
      const source = versioned.replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// BASE_PATH is set by the GitHub Pages workflow (e.g. "/BoardSketch/").
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), serviceWorker()],
});
