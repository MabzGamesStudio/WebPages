import { limitsFor } from '../../lib/context';
import { updateSettings, useStore } from '../../lib/store';
import type { ModelInfo, ModelOverride, Override } from '../../types';

const cap = (v: boolean | null) => (v === null ? 'unknown' : v ? 'yes' : 'no');

function ModelRow({ model }: { model: ModelInfo }) {
  const { settings } = useStore();
  const o = settings.overrides[model.id] ?? {};
  const limits = limitsFor(settings, model.id);
  const set = (patch: ModelOverride) =>
    updateSettings({ overrides: { ...settings.overrides, [model.id]: { ...o, ...patch } } });
  const num = (v: string) => (Number(v) > 0 ? Math.floor(Number(v)) : undefined);

  return (
    <details className="model">
      <summary>
        <span>{model.id}</span>
        <small>
          {limits.contextWindow.toLocaleString()} ctx ({limits.contextSource})
          {limits.vision && ' · images'}
          {limits.tools && ' · tools'}
        </small>
      </summary>
      <div className="grid">
        <label>
          Context window (tokens)
          <input
            type="number"
            min={512}
            value={o.contextWindow ?? ''}
            placeholder={`Default: ${model.defaultContext ?? 'server decides'}`}
            onChange={(e) => set({ contextWindow: num(e.target.value) })}
          />
          {model.maxContext && <small>Model maximum: {model.maxContext.toLocaleString()}</small>}
        </label>
        <label>
          Max output (tokens)
          <input
            type="number"
            min={1}
            value={o.maxOutput ?? ''}
            placeholder={`Default: ${model.defaultMaxOutput ?? 'server decides'}`}
            onChange={(e) => set({ maxOutput: num(e.target.value) })}
          />
        </label>
        {(['vision', 'tools'] as const).map((key) => (
          <label key={key}>
            {key === 'vision' ? 'Image input' : 'Tool use'}
            <select value={o[key] ?? 'auto'} onChange={(e) => set({ [key]: e.target.value as Override })}>
              <option value="auto">Auto (detected: {cap(model[key])})</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
        ))}
      </div>
      <button
        className="link"
        onClick={() => {
          const rest = { ...settings.overrides };
          delete rest[model.id];
          updateSettings({ overrides: rest });
        }}
      >
        Reset to model defaults
      </button>
    </details>
  );
}

export function ModelSettings() {
  const { settings } = useStore();
  return (
    <section className="card">
      <h2>Models</h2>
      {!settings.models.length ? (
        <p className="muted">Fetch models to see them here.</p>
      ) : (
        <>
          <label>
            Default model for new chats
            <select
              value={settings.defaultModel}
              onChange={(e) => updateSettings({ defaultModel: e.target.value })}
            >
              {settings.models.map((m) => (
                <option key={m.id}>{m.id}</option>
              ))}
            </select>
          </label>
          <p className="muted">
            Leave a field empty to use the default.
            {settings.detected !== 'ollama' &&
              ' This server does not accept a context size per request: the value here only controls compression, so set the matching size on the server.'}
            {settings.detected === 'ollama' &&
              ' An "assumed" size is replaced with the real one after the model first replies.'}
          </p>
          {settings.models.map((m) => (
            <ModelRow key={m.id} model={m} />
          ))}
        </>
      )}
    </section>
  );
}
