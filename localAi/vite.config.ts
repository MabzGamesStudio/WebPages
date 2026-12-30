import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { siteChrome } from '../shared/viteSiteChrome.mjs';

export default defineConfig({
  // Relative asset paths, so the build works from any sub-folder.
  base: './',
  plugins: [react(), ...siteChrome()],
  build: {
    outDir: '../pages/localAi',
    // Required because outDir is outside the project. This folder is wiped on every build.
    emptyOutDir: true,
  },
});
