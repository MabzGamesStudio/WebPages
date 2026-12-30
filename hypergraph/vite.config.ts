import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { siteChrome } from '../shared/viteSiteChrome.mjs';

const SERVER_PORT = Number(process.env.PORT ?? 3001);

/** Where `npm run build:pages` puts the static site, next to the project folder. */
const PAGES_DIR = path.resolve(import.meta.dirname, '../pages/hypergraph');
/** The one folder in there that the build owns: emptied each time, so old bundles do not pile up. */
const PAGES_ASSETS = 'hg-assets';

export default defineConfig(({ mode }) => ({
  // relative URLs, so the static site works at whatever path it is hosted
  base: mode === 'pages' ? './' : '/',
  plugins: [
    react(),
    ...siteChrome(),
    {
      name: 'clean-pages-assets',
      apply: 'build',
      buildStart() {
        if (mode === 'pages') rmSync(path.join(PAGES_DIR, PAGES_ASSETS), { recursive: true, force: true });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    // The Express server owns persistence; Vite proxies /api to it during development.
    proxy: {
      '/api': `http://localhost:${SERVER_PORT}`,
    },
  },
  build:
    mode === 'pages'
      ? // never empty the whole folder: it may hold other files of the website
        { outDir: PAGES_DIR, emptyOutDir: false, assetsDir: PAGES_ASSETS, sourcemap: false }
      : { outDir: 'dist', sourcemap: true },
}));
