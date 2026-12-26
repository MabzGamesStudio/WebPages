/**
 * Local server for the hypergraph editor.
 *
 * Responsibilities (keep this file thin):
 *  - REST API under /api for loading / saving project JSON files on disk
 *  - In production, serve the built client from /dist (SPA fallback)
 *
 * All editor logic lives in the client. The server treats project files as
 * opaque JSON documents and never interprets graph semantics.
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectsRouter } from './routes/projects';
import { ensureDataDir } from './storage/fileStore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3001);
const IS_PROD = process.env.NODE_ENV === 'production';

async function main(): Promise<void> {
  await ensureDataDir();

  const app = express();
  // Projects may embed images as data URIs, so allow large bodies.
  app.use(express.json({ limit: '500mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/projects', projectsRouter);

  if (IS_PROD) {
    const dist = path.resolve(__dirname, '../dist');
    app.use(express.static(dist));
    // SPA fallback: anything that is not /api and not a static file gets index.html.
    app.use((_req, res) => {
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`[hypergraph] server listening on http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
