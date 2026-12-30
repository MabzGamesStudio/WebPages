/*
 * Vite helper for the shared site chrome.
 *
 * Why this exists: Vite treats <link rel="icon" href="../favicons/..."> as a
 * project asset. It copies the file into the build output and rewrites the URL,
 * so the built page stops pointing at the repository's favicons folder. This
 * plugin keeps those links untouched by Vite and makes them point at the
 * favicons folder in both modes:
 *
 *   dev    ../favicons/<project>/...      (served from the repo root by the
 *                                         middleware below)
 *   build  ../../favicons/<project>/...   (pages/<project>/ -> repo root)
 *
 * Add it to every Vite config:  plugins: [..., ...siteChrome()]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(MODULE_DIR, '..');
const FAVICONS_DIR = path.join(REPO_ROOT, 'favicons');

const TAG_RE = /<link\b[^>]*\brel\s*=\s*["'](?:shortcut icon|icon|apple-touch-icon|apple-touch-icon-precomposed|manifest)["'][^>]*>/gi;
const TOKEN_RE = /<!--site-favicon:([A-Za-z0-9+/=]+)-->/g;

const MIME_TYPES = {
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

function toBuildHref(tag) {
  // The source pages live one level below the repo root (two for atomSim/web);
  // the built pages live at pages/<project>/ so the favicons live two up.
  return tag.replace(/(href\s*=\s*["'])(?:\.\.\/)+favicons\//i, '$1../../favicons/');
}

/**
 * @returns {import('vite').Plugin[]}
 */
export function siteChrome() {
  let command = 'serve';

  return [
    {
      name: 'site-chrome:protect-favicons',
      enforce: 'pre',
      configResolved(config) {
        command = config.command;
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html.replace(TAG_RE, (tag) => {
            if (!/favicons\//i.test(tag)) return tag;
            return '<!--site-favicon:' + Buffer.from(tag, 'utf8').toString('base64') + '-->';
          });
        },
      },
    },
    {
      name: 'site-chrome:restore-favicons',
      enforce: 'post',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          return html.replace(TOKEN_RE, (_, encoded) => {
            const tag = Buffer.from(encoded, 'base64').toString('utf8');
            return command === 'build' ? toBuildHref(tag) : tag;
          });
        },
      },
    },
    {
      name: 'site-chrome:serve-favicons',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url) return next();
          const pathname = req.url.split('?')[0];
          if (!pathname.startsWith('/favicons/')) return next();

          let relative;
          try {
            relative = decodeURIComponent(pathname.slice('/favicons/'.length));
          } catch {
            return next();
          }

          const file = path.resolve(FAVICONS_DIR, relative);
          if (file !== FAVICONS_DIR && !file.startsWith(FAVICONS_DIR + path.sep)) return next();

          fs.stat(file, (error, stat) => {
            if (error || !stat.isFile()) return next();
            res.statusCode = 200;
            res.setHeader('Content-Type', MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-cache');
            fs.createReadStream(file).pipe(res);
          });
        });
      },
    },
  ];
}

export default siteChrome;
