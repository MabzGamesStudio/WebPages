import { useState } from 'react';
import { log } from '../../lib/log';
import { detect, fetchModels, normalizeUrl } from '../../lib/providers';
import { webSearch } from '../../lib/search';
import { testRelay } from '../../lib/relay';
import { setSafeScreen, useSafeScreen } from '../../lib/safeScreen';
import { getState, updateSettings, useStore } from '../../lib/store';
import type { Settings } from '../../types';
import { DefaultsPanel } from './DefaultsPanel';
import { ModelSettings } from './ModelSettings';

type Result = { ok: boolean; text: string } | null;

const NAMES = { ollama: 'Ollama', lmstudio: 'LM Studio', llamacpp: 'llama.cpp', openai: 'OpenAI-compatible' };

export function SettingsPage() {
  const { settings } = useStore();
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [searchResult, setSearchResult] = useState<Result>(null);
  const [torResult, setTorResult] = useState<Result>(null);
  const [relayResult, setRelayResult] = useState<Result>(null);
  const safeScreen = useSafeScreen();

  // Changing the connection makes the fetched model list stale.
  const connection = (patch: Partial<Settings>) => {
    setResult(null);
    updateSettings({ ...patch, detected: undefined, models: [] });
  };

  const run = async (label: string, action: () => Promise<string>, show = setResult) => {
    setWorking(true);
    show(null);
    try {
      show({ ok: true, text: await action() });
    } catch (e) {
      log('error', `${label} failed`, e);
      show({ ok: false, text: (e as Error).message });
    } finally {
      setWorking(false);
    }
  };

  const test = () =>
    run('Connection test', async () => {
      updateSettings({ serverUrl: normalizeUrl(settings.serverUrl) });
      const kind = await detect(getState().settings);
      updateSettings({ detected: kind });
      return `Connected to an ${NAMES[kind]} server.`;
    });

  const fetchList = () =>
    run('Fetching models', async () => {
      updateSettings({ serverUrl: normalizeUrl(settings.serverUrl) });
      const kind = await detect(getState().settings);
      const models = await fetchModels(getState().settings, kind);
      updateSettings({ detected: kind, models });
      if (!models.length) throw new Error('The server has no chat models');
      return `Found ${models.length} model${models.length === 1 ? '' : 's'} on ${NAMES[kind]}.`;
    });

  const banner = (r: Result) =>
    r && (
      <p className={`banner ${r.ok ? 'banner--ok' : 'banner--error'}`} role="status">
        {r.text}
      </p>
    );

  return (
    <div className="settings">
      <div className="column">
        <h1>Settings</h1>

        <section className="card">
          <h2>LLM server</h2>
          <label>
            Server URL
            <input
              type="url"
              value={settings.serverUrl}
              placeholder="http://192.168.1.50:11434"
              disabled={working}
              onChange={(e) => connection({ serverUrl: e.target.value })}
            />
          </label>
          <div className="grid">
            <label>
              Server type
              <select
                value={settings.serverType}
                onChange={(e) => connection({ serverType: e.target.value as Settings['serverType'] })}
              >
                <option value="auto">Auto-detect</option>
                <option value="ollama">Ollama</option>
                <option value="openai">LM Studio, llama.cpp, vLLM (OpenAI API)</option>
              </select>
            </label>
            <label>
              API key (optional)
              <input
                type="password"
                autoComplete="off"
                value={settings.apiKey}
                onChange={(e) => connection({ apiKey: e.target.value })}
              />
            </label>
          </div>
          <div className="row">
            <button className="button" onClick={test} disabled={working || !settings.serverUrl}>
              Test connection
            </button>
            <button className="button button--primary" onClick={fetchList} disabled={working || !settings.serverUrl}>
              Fetch models
            </button>
            {working && <span className="muted">Working…</span>}
          </div>
          {banner(result)}
        </section>

        <ModelSettings />

        <section className="card">
          <h2>Screen safe area</h2>
          <p className="muted">Keeps the app clear of the notch, rounded corners and home bar on phones.</p>
          <div className="row">
            <button className={`button${safeScreen ? ' button--primary' : ''}`} aria-pressed={safeScreen} onClick={() => setSafeScreen(!safeScreen)}>
              Safe screen: {safeScreen ? 'on' : 'off'}
            </button>
          </div>
        </section>

        <DefaultsPanel />

        <section className="card">
          <h2>Compression model</h2>
          <label>
            Model that writes summaries
            <select value={settings.compressionModel} onChange={(e) => updateSettings({ compressionModel: e.target.value })}>
              <option value="">The chat's own model</option>
              {settings.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
            <small>A small, fast model with a large context window works well here.</small>
          </label>
        </section>

        <section className="card">
          <h2>Web search tool</h2>
          <p className="muted">
            Browsers cannot query search engines directly. Use the included proxy (<code>npm run search-proxy</code>),
            which can sit in front of SearXNG and Tor (see the README). Search stays off in each chat until you turn it on.
          </p>
          <div className="grid">
            <label>
              Provider
              <select
                value={settings.searchType}
                onChange={(e) => {
                  setSearchResult(null);
                  updateSettings({ searchType: e.target.value as Settings['searchType'] });
                }}
              >
                <option value="none">Not set up</option>
                <option value="proxy">Included search proxy</option>
                <option value="searxng">SearXNG directly (needs CORS headers)</option>
              </select>
            </label>
            {settings.searchType !== 'none' && (
              <label>
                Search URL
                <input
                  type="url"
                  value={settings.searchUrl}
                  placeholder={settings.searchType === 'proxy' ? 'http://192.168.1.50:8787' : 'http://192.168.1.50:8080'}
                  onChange={(e) => updateSettings({ searchUrl: e.target.value })}
                />
              </label>
            )}
            {settings.searchType === 'proxy' && (
              <label>
                Proxy token (if you set one)
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.searchToken}
                  onChange={(e) => updateSettings({ searchToken: e.target.value })}
                />
              </label>
            )}
          </div>
          {settings.searchType !== 'none' && (
            <div className="row">
              <button
                className="button"
                disabled={working || !settings.searchUrl}
                onClick={() =>
                  run(
                    'Search test',
                    async () => {
                      const r = await webSearch(getState().settings, 'open source software');
                      if (!r.length) throw new Error('The search worked but returned no results');
                      return `Search works: ${r.length} results.`;
                    },
                    setSearchResult,
                  )
                }
              >
                Test search
              </button>
            </div>
          )}
          <label>
            Instruction added to the system prompt when web search is on
            <textarea
              rows={4}
              value={settings.searchPrompt}
              onChange={(e) => updateSettings({ searchPrompt: e.target.value })}
            />
          </label>
          {banner(searchResult)}

          <h3>Tor search (optional)</h3>
          <p className="muted">
            Address of a search proxy that goes out through Tor (the <code>searxng/</code> setup in the README). When
            set, "Web search: Tor on" appears in the chat header.
          </p>
          <div className="grid">
            <label>
              Tor search URL
              <input
                type="url"
                value={settings.torSearchUrl}
                placeholder="http://192.168.1.50:8787"
                onChange={(e) => {
                  setTorResult(null);
                  updateSettings({ torSearchUrl: e.target.value });
                }}
              />
            </label>
            <label>
              Tor proxy token (if you set one)
              <input
                type="password"
                autoComplete="off"
                value={settings.torSearchToken}
                onChange={(e) => updateSettings({ torSearchToken: e.target.value })}
              />
            </label>
          </div>
          {settings.torSearchUrl && (
            <div className="row">
              <button
                className="button"
                disabled={working}
                onClick={() =>
                  run(
                    'Tor search test',
                    async () => {
                      const r = await webSearch(getState().settings, 'open source software', undefined, false, 'tor');
                      if (!r.length) throw new Error('The search worked but returned no results');
                      return `Tor search works: ${r.length} results.`;
                    },
                    setTorResult,
                  )
                }
              >
                Test Tor search
              </button>
            </div>
          )}
          {banner(torResult)}
        </section>

        <section className="card">
          <h2>Background replies (relay)</h2>
          <p className="muted">
            Optional. When a phone locks or Safari suspends this page, the browser drops the connection and the reply
            stops. The relay (<code>npm run relay</code>, see the README) runs the whole reply on your server, and this page
            picks the reply up again when you come back. Leave empty to talk to the LLM server directly.
          </p>
          <div className="grid">
            <label>
              Relay URL
              <input
                type="url"
                value={settings.relayUrl}
                placeholder="http://192.168.1.50:8788"
                onChange={(e) => {
                  setRelayResult(null);
                  updateSettings({ relayUrl: e.target.value });
                }}
              />
            </label>
            <label>
              Relay token
              <input
                type="password"
                autoComplete="off"
                value={settings.relayToken}
                onChange={(e) => updateSettings({ relayToken: e.target.value })}
              />
            </label>
          </div>
          <label>
            Keep temporary chats for (minutes after you leave)
            <input
              type="number"
              min={1}
              max={120}
              value={settings.relayTempMinutes}
              onChange={(e) => updateSettings({ relayTempMinutes: Math.min(120, Math.max(1, Math.round(Number(e.target.value)) || 5)) })}
            />
            <small>Default 5. Stored chat replies wait on the relay until this app has saved them.</small>
          </label>
          <div className="row">
            <button
              className="button"
              disabled={working || !settings.relayUrl}
              onClick={() => run('Relay test', () => testRelay(getState().settings), setRelayResult)}
            >
              Test connection
            </button>
          </div>
          {banner(relayResult)}
        </section>
      </div>
    </div>
  );
}
