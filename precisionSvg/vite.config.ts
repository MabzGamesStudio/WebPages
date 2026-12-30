import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { siteChrome } from '../shared/viteSiteChrome.mjs';

// The build is one self-contained dist/index.html: open it straight from disk, no server.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile(), ...siteChrome()],
});
