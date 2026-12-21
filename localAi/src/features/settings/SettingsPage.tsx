import { useState } from 'react';
import { log } from '../../lib/log';
import { detect, fetchModels, normalizeUrl } from '../../lib/providers';
import { webSearch } from '../../lib/search';
import { getState, updateSettings, useStore } from '../../lib/store';
import type { Settings } from '../../types';
import { LogPanel } from './LogPanel';
import { ModelSettings } from './ModelSettings';

type Result = { ok: boolean; text: string } | null;

const NAMES = { ollama: 'Ollama', lmstudio: 'LM Studio', llamacpp: 'llama.cpp', openai: 'OpenAI-compatible' };

export function SettingsPage() {
  const { settings } = useStore();
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [searchResult, setSearchResult] = useState<Result>(null);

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
      show({ ok: false, text: `${(e as Error).message} (details in the log below)` });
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
      const current = getState().settings.defaultModel;
      updateSettings({
        detected: kind,
        models,
        defaultModel: models.some((m) => m.id === current) ? current : (models[0]?.id ?? ''),
      });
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
          <h2>Chat behaviour</h2>
          <label>
            System prompt (optional)
            <textarea
              rows={3}
              value={settings.systemPrompt}
              onChange={(e) => updateSettings({ systemPrompt: e.target.value })}
            />
          </label>
          <div className="grid">
            <label>
              Compress at {settings.compressAt}% of usable context
              <input
                type="range"
                min={40}
                max={95}
                step={5}
                value={settings.compressAt}
                onChange={(e) => updateSettings({ compressAt: Number(e.target.value) })}
              />
            </label>
            <label>
              Recent messages kept word for word
              <input
                type="number"
                min={2}
                max={40}
                value={settings.keepRecent}
                onChange={(e) => updateSettings({ keepRecent: Math.min(40, Math.max(2, Number(e.target.value) || 2)) })}
              />
            </label>
          </div>
        </section>

        <section className="card">
          <h2>Web search tool</h2>
          <p className="muted">
            Browsers cannot query search engines directly. Use the included proxy (<code>npm run search-proxy</code>)
            or your own SearXNG server. Search stays off in each chat until you turn it on.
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
                <option value="searxng">SearXNG (JSON and CORS enabled)</option>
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
          {banner(searchResult)}
        </section>

        <LogPanel />
      </div>
    </div>
  );
}
