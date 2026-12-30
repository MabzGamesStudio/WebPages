#!/usr/bin/env node
// Copies the canonical shared browser scripts into the one project that serves
// static files without a bundler (webTools). Everything else either imports
// ../shared/... through Vite or references ../../shared/... at runtime.
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['safeScreenSpace.js', 'faviconFallback.js'];
const dest = join(root, 'webTools', 'js');

await mkdir(dest, { recursive: true });
for (const file of files) {
    await copyFile(join(root, 'shared', file), join(dest, file));
    console.log(`✓ synced shared/${file} → webTools/js/${file}`);
}
