# localAi

Chat web app for your own LLM server. React, TypeScript, SCSS, built with Vite.

## Run

Needs Node 22.12 or newer.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # writes to ../pages/localAi (that folder is emptied first)
```

Serve the build over HTTP(S); opening `index.html` as a file does not work.

## Connect your LLM server

Open **Settings**, enter the URL, press **Fetch models**. The server must allow the
page's origin (scheme + host + port, no path).

| Server | Default port | What to set |
| --- | --- | --- |
| Ollama | 11434 | `OLLAMA_ORIGINS=https://your-site.example` and, for another machine, `OLLAMA_HOST=0.0.0.0` |
| LM Studio | 1234 | Enable CORS, and "Serve on local network" for another machine |
| llama.cpp | 8080 | `--host 0.0.0.0` for another machine; add `--jinja` for tool use |

If the page is served over **HTTPS** and the server is plain HTTP on your network,
Chrome and Edge ask for "local network access" permission; allow it. Other browsers may
block the request. A private IP or `.local` name works; other HTTP host names do not.

Anyone who can reach an exposed LLM server can use it. Keep it on a trusted network or VPN.

## Web search

Run on any machine your browser can reach:

```sh
HOST=0.0.0.0 ALLOWED_ORIGIN=https://your-site.example PROXY_TOKEN=pick-something npm run search-proxy
```

Then in Settings choose "Included search proxy". Turn **Web search** on in a chat.
The toggle appears only for models that support tools.

## How it behaves

- **Stored chats** live in this browser's IndexedDB. They do not sync between devices.
- **Temporary chats** are kept in memory only. (Your LLM server may still keep its own logs.)
- **Compression**: before a message is sent, if the estimated prompt is over the threshold
  (default 75% of context minus room for the reply), older messages are summarised by the
  same model. You still see the originals. Token counts are estimates.
- **Defaults**: with no override, no context or output limit is sent, so the server's own
  defaults apply.
- Settings, including any API key, are saved unencrypted in this browser's localStorage.

## Layout

```
src/features/chat       chat screen
src/features/settings   settings, model overrides, log
src/lib                 server APIs, storage, compression, tools
src/styles              SCSS
server/search-proxy.mjs optional web-search proxy
```

Add image or voice generation as new folders under `src/features`.
