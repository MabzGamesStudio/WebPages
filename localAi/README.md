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

Browsers cannot query search engines directly, so the app talks to a small search proxy
(`server/search-proxy.mjs`) that adds the CORS headers. Quickest start, no Tor:

```sh
HOST=0.0.0.0 ALLOWED_ORIGIN=https://your-site.example PROXY_TOKEN=pick-something npm run search-proxy
```

Then in Settings choose "Included search proxy". Pick **Web search: on** in a chat (the
dropdown at the top); it appears only for models that support tools. The text that tells
the model when to search is editable under Web search in Settings.

### Search through Tor

`searxng/` holds a ready setup: Tor, then SearXNG, then the search proxy.

```sh
cd searxng
SECRET=$(openssl rand -hex 32) PROXY_TOKEN=pick-something \
  ALLOWED_ORIGIN=https://your-site.example docker compose up -d --build
```

In Settings, under "Tor search", enter `http://<that machine>:8787` and the token. The chat's web search
dropdown then offers **Tor on**; that option is hidden until a Tor search URL is set. You can keep both: the
plain proxy for **on** and the Tor stack for **Tor on** (run them on different ports).

What matters in SearXNG's `settings.yml` (already set in `searxng/settings.yml`):

```yaml
search:
  formats: [html, json]          # json is required
outgoing:
  proxies:
    all://:
      - socks5h://tor:9050       # socks5h, so Tor resolves names. Use 127.0.0.1:9050 if Tor runs on the host.
  using_tor_proxy: true
  extra_proxy_timeout: 10.0      # Tor adds latency
  request_timeout: 8.0           # defaults are 2 s and 10 s, too short for Tor
  max_request_timeout: 20.0
```

Without Docker: install Tor (`apt install tor`, it listens on `127.0.0.1:9050`), put the YAML above in
SearXNG's settings with that address, and run `SEARXNG_URL=http://127.0.0.1:8080 npm run search-proxy`.

Notes: some engines show CAPTCHAs to Tor exit nodes, so enable several engines and check SearXNG's
preferences page to see which ones return results. Tor hides your IP from the search engines, not
your queries from the proxy or SearXNG, and it does not hide that you use Tor from your network.
The Tor and SearXNG containers publish no ports; only the proxy does, protected by the token.

## Replies that survive a locked phone (relay)

A web page cannot keep a network stream alive once Safari suspends it. Keeping the screen on
(this app asks for that while replying, where the browser allows) only helps while the page is
visible. The reliable fix is server side:

```sh
UPSTREAM_URL=http://127.0.0.1:11434 RELAY_TOKEN=pick-something HOST=0.0.0.0 \
  ALLOWED_ORIGIN=https://your-site.example npm run relay
```

In Settings, under "Background replies", enter the relay URL and token. The relay forwards chat requests
to the LLM server, keeps generating if the page goes away, and the page reconnects and continues
from the last line it received when you return. It keeps replies in memory only, deletes a job as soon as the page
has received it, never logs message text, and only forwards to the one server in `UPSTREAM_URL`.
Limits: it resumes a page that was suspended and woken. If iOS discards the page and it reloads, the
partial reply that had arrived is kept but the stream is not re-attached.

## Temporary chats and server logs

The app never stores temporary chats, but your LLM server is separate:

- Ollama keeps no chat history through its API. Its server log records each request line, not message text
  (the docs do not say what `OLLAMA_DEBUG` adds, so leave it unset). Check your own logs by sending a
  made-up word in a temporary chat and searching the log for it (macOS `~/.ollama/logs/server.log`,
  Linux `journalctl -u ollama`, Docker `docker logs`).
- Anything in front of Ollama (nginx, Caddy, a tunnel) can log bodies or URLs; check its config too.
- Set "Unload model after each reply" for temporary chats in Settings, Defaults. That sends
  `keep_alive: 0`, so Ollama frees the model and its cache right away instead of after 5 minutes.
- LM Studio has its own logging in the app's developer tab; turn it off or clear it. llama.cpp: avoid its verbose and
  log-file options, and check what it prints.

## Status button

The four dots beside Send: green = LLM server, purple = web search, orange = relay, blue = Tor search. Gray means not set up,
red means not connecting. It checks when a chat opens and when you tap it (which also shows details). Restart `relay.mjs` and `search-proxy.mjs`
after updating, because they now answer `/health`.

## How it behaves

- **Stored chats** live in this browser's IndexedDB. They do not sync between devices.
- **Temporary chats** are kept in memory only. (Your LLM server may still keep its own logs.)
- **Compression**: before a message is sent, if the estimated prompt is over the threshold
  (default 75% of context minus room for the reply), older messages are summarised. You still see the originals.
  Summaries are capped (default 300 tokens), reasoning is switched off while summarising, you can pick a separate
  model to write them, and if the model fails the app trims instead of stopping. Token counts are estimates.
- **Defaults**: with no override, no context or output limit is sent, so the server's own
  defaults apply.
- **Defaults**: Settings, Defaults lets you set web search, reasoning, system prompt, compression and display
  per chat type (stored/temporary), per model, or both. The most specific match wins.
- **Sending**: on desktop Enter sends and Shift+Enter adds a new line. On iPhone and iPad, Return always adds a
  new line; tap Send. Ctrl/Cmd+Enter sends everywhere.
- **Compression marks**: each compression leaves a dashed marker in the chat at the point it happened; open it to read the summary.
- **Errors**: shown where they happen (Settings banners, the chat). Technical detail goes to the browser console.
- Settings, including any API key, are saved unencrypted in this browser's localStorage.

## Layout

```
src/features/chat       chat screen
src/features/settings   settings, defaults, model overrides
src/lib                 server APIs, storage, compression, tools
src/styles              SCSS
server/search-proxy.mjs web-search proxy
server/relay.mjs        optional reply relay
searxng/                Tor + SearXNG + proxy, docker compose
```

Add image or voice generation as new folders under `src/features`.
