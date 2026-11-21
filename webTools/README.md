# Web Tools

A small static site: a searchable list of web tools plus an "Add" page that turns an AI
conversation into a new tool.

## Serve / build

From this folder (`webTools/`):

```bash
npm run dev          # local dev server (also enables "Save to the website")
npm run dev:static   # plain static server (no writing)
npm run build        # build the publishable site into ../pages/webTools
npm run build:serve  # build, then serve the built site
```

From the repository root, the same scripts are available through the root `package.json`:

```bash
npm run dev          # -> npm --prefix webTools run dev
npm run build        # -> npm --prefix webTools run build
```

### Ports

The dev server defaults to **port 5502**. VS Code Live Server is configured for port 5501
(`.vscode/settings.json`), so the two servers can run at the same time without colliding:

| Server | Port | Root it serves |
| --- | --- | --- |
| VS Code Live Server | 5501 | repository root (URLs like `/webTools/index.html`) |
| `npm run dev` | 5502 | `webTools/` (URLs like `/index.html`) |

If 5502 is already taken the dev server automatically tries the next free port (up to 12
ports) and prints the URL it actually bound to. Set `PORT=xxxx npm run dev` to choose one.

The dev server also tolerates URLs that include the folder name: `/webTools/index.html`
redirects to `/index.html`, so links copied from the Live Server URL style still work.

### `npm run dev` — writing tools from the page

The dev server (`dev-server.mjs`) binds to `127.0.0.1` and adds what a static host cannot:

- `GET /api/dev` — whether writing is available, plus the git branch / dirty state.
- `POST /api/save-tool` — writes `tools/<id>/index.html` (adding the `TOOL_META` block when
  the AI output lacks one), runs the build into `pages/webTools/`, then
  `git add webTools pages/webTools`, `git commit`, and `git push` (checkbox on the page).

Add.html shows its **Save to the website (dev server)** step only when that API answers, so
the page behaves exactly as before on GitHub Pages, `npm run dev:static`, or VS Code Live
Server. The GitHub website editor can't run git for you; use `npm run dev` for the one-click
write → commit → push, or edit/commit on GitHub by hand.

## Add page — title, description, prompt

`add.html` has a title field and a description field at the top. The description is injected
into the prompt template's `{{TOOL_DESCRIPTION}}` placeholder when you press **Copy Prompt**.
Advanced Settings shows the template plus a live **Final prompt preview** so you can see
exactly what will be copied before you copy it.

## Live Server / injected HTML

`js/no-inject.js` is loaded first in the pages: it removes the reload `<script>` (and any
injected overlay) that VS Code Live Server and similar servers add to served HTML. It is a
no-op in the built site and under `npm run dev`.

The pages also avoid literal `</body>` / `</script>` closing tags inside their own scripts
(they build those strings at runtime). Live Server injects its reload script before the
first closing-body tag it finds, so a literal tag inside a script string would put the
injection in the middle of the script and break the page. Keeping the tags out of the
strings means the injection lands in the real document and the page keeps working.

## Troubleshooting

- **`npm run dev` exits with EADDRINUSE** — another server already holds the port. The dev
  server now moves to the next free port automatically; read the printed URL. If you want a
  specific port, use `PORT=5510 npm run dev`.
- **`Not found: /webTools/index.html`** — that URL belongs to the Live Server style (port
  5501). The dev server serves `webTools/` as its root, so use `/index.html` on 5502, or
  just open the URL the dev server prints. The `/webTools/...` form now redirects
  automatically.
- **Copy button does nothing** — the page's module script did not run. Reload the page and
  check the browser console; make sure the page is served by `npm run dev` or Live Server
  (not opened as a `file://` URL).
