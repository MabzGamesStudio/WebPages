import { useState } from 'react';
import { inheritedDefaults, reasoningChoices, setRule } from '../../lib/defaults';
import { searchConfigured, torAvailable } from '../../lib/search';
import { updateSettings, useStore } from '../../lib/store';
import type { ChatDefaults, Rule } from '../../types';

const yesNo = (v: boolean) => (v ? 'On' : 'Off');

export function DefaultsPanel() {
  const { settings } = useStore();
  const [chatType, setChatType] = useState<Rule['chatType']>('all');
  const [model, setModel] = useState('*');
  const rule = settings.rules.find((r) => r.chatType === chatType && r.model === model);
  const own = rule?.values ?? {};
  const inherited = inheritedDefaults(settings, chatType, model);
  const set = (key: keyof ChatDefaults, value: unknown) =>
    updateSettings({ rules: setRule(settings.rules, chatType, model, { [key]: value }) });
  const hint = (key: keyof ChatDefaults, show: (v: never) => string) => `Inherit (${show(inherited[key] as never) || 'none'})`;

  const bool = (key: 'unloadAfterReply' | 'expandReasoning', label: string, help?: string) => (
    <label>
      {label}
      <select
        value={own[key] === undefined ? '' : own[key] ? 'on' : 'off'}
        onChange={(e) => set(key, e.target.value === '' ? undefined : e.target.value === 'on')}
      >
        <option value="">{hint(key, yesNo)}</option>
        <option value="on">On</option>
        <option value="off">Off</option>
      </select>
      {help && <small>{help}</small>}
    </label>
  );
  const num = (key: 'compressAt' | 'keepRecent' | 'summaryTokens', label: string, min: number, max: number, help: string) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={own[key] ?? ''}
        placeholder={hint(key, String)}
        onChange={(e) => {
          const n = Number(e.target.value);
          set(key, e.target.value === '' ? undefined : Math.min(max, Math.max(min, Math.round(n) || min)));
        }}
      />
      <small>{help}</small>
    </label>
  );

  return (
    <section className="card">
      <h2>Defaults</h2>
      <p className="muted">
        Pick who the settings apply to, then change them. Anything left on "Inherit" uses the next broader setting.
        The most specific match wins: all chats, then stored or temporary chats, then a model, then a model in stored or
        temporary chats. New chats start from these; you can still change a chat from its header.
      </p>
      <div className="grid">
        <label>
          Chats
          <select value={chatType} onChange={(e) => setChatType(e.target.value as Rule['chatType'])}>
            <option value="all">All chats</option>
            <option value="stored">Stored chats</option>
            <option value="temporary">Temporary chats</option>
          </select>
        </label>
        <label>
          Models
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="*">All models</option>
            {settings.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </select>
        </label>
      </div>

      <h3>Chat</h3>
      <div className="grid">
        {model === '*' && (
          <label>
            Model for new chats
            <select value={own.model ?? ''} onChange={(e) => set('model', e.target.value || undefined)}>
              <option value="">{hint('model', (v: string) => v || 'first model')}</option>
              {settings.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Web search in new chats
          <select value={own.webSearch ?? ''} onChange={(e) => set('webSearch', e.target.value || undefined)}>
            <option value="">{hint('webSearch', (v: string) => v)}</option>
            <option value="off">Off</option>
            {(searchConfigured(settings) || own.webSearch === 'on') && <option value="on">On</option>}
            {(torAvailable(settings) || own.webSearch === 'tor') && <option value="tor">Tor on</option>}
          </select>
        </label>
        <label>
          Reasoning
          <select
            value={own.reasoning ?? ''}
            onChange={(e) => set('reasoning', e.target.value || undefined)}
          >
            <option value="">{hint('reasoning', (v: string) => v)}</option>
            {reasoningChoices(settings, model === '*' ? '' : model).map((c) => (
              <option key={c.value} value={c.value}>
                {c.value === 'default' ? 'Model default' : c.label}
              </option>
            ))}
          </select>
          <small>Only applies to models that can reason.</small>
        </label>
        {bool('unloadAfterReply', 'Unload model after each reply', 'Ollama only. Frees the model and its cache from memory; the next reply starts slower.')}
      </div>
      <label>
        Extra system prompt
        <textarea
          rows={3}
          value={own.systemPrompt ?? ''}
          placeholder={inherited.systemPrompt ? `Inherit: ${inherited.systemPrompt.slice(0, 80)}` : 'Inherit (none)'}
          onChange={(e) => set('systemPrompt', e.target.value === '' ? undefined : e.target.value)}
        />
      </label>

      <h3>Compression</h3>
      <div className="grid">
        {num('compressAt', 'Compress at (% of usable context)', 30, 95, 'Lower this for small models.')}
        {num('keepRecent', 'Recent messages kept word for word', 2, 40, 'Fewer means more room, but less detail.')}
        {num('summaryTokens', 'Maximum summary length (tokens)', 80, 2000, 'Short summaries suit small models. About 300 is a good start.')}
      </div>

      <h3>Interface</h3>
      <div className="grid">
        <label>
          Text size
          <select value={own.fontSize ?? ''} onChange={(e) => set('fontSize', e.target.value || undefined)}>
            <option value="">{hint('fontSize', (v: string) => v)}</option>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
        {bool('expandReasoning', 'Show reasoning expanded')}
      </div>

      <div className="row">
        <button className="link" disabled={!rule} onClick={() => updateSettings({ rules: settings.rules.filter((r) => r !== rule) })}>
          Clear everything set for this selection
        </button>
        <span className="muted">
          {settings.rules.length} selection{settings.rules.length === 1 ? '' : 's'} customised in total.
        </span>
      </div>
    </section>
  );
}
