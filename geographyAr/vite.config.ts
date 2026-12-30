import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { siteChrome } from '../shared/viteSiteChrome.mjs';

export default defineConfig(({ mode }) => ({
  // Relative asset URLs, so the build works from any sub-folder (e.g. /geographyAr/).
  base: './',
  // `dev:phone` serves over HTTPS: phones refuse camera/GPS/motion on plain HTTP.
  plugins: [react(), ...(mode === 'phone' ? [basicSsl()] : []), ...siteChrome()],
  build: {
    outDir: '../pages/geographyAr',
    emptyOutDir: true,
  },
}));
