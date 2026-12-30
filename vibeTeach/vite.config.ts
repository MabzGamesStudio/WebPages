import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { siteChrome } from '../shared/viteSiteChrome.mjs';


export default defineConfig({
    plugins: [react(), ...siteChrome()],
    base: './',
    build: {
        outDir: '../pages/vibeTeach',
        emptyOutDir: true,
    },
});