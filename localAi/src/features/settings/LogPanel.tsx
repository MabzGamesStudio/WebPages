import { useState } from 'react';
import { clearLogs, useLogs } from '../../lib/log';

export function LogPanel() {
  const logs = useLogs();
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [copied, setCopied] = useState('');
  const shown = logs.filter((l) => !errorsOnly || l.level !== 'info').reverse();
  const asText = () =>
    shown.map((l) => `${l.time} [${l.level}] ${l.message}${l.detail ? `\n${l.detail}` : ''}`).join('\n\n');

  return (
    <section className="card">
      <h2>Log</h2>
      <p className="muted">Newest first. Kept until this tab is closed. Request bodies and API keys are not logged. Server error messages are recorded as received, and search queries from stored chats appear in URLs.</p>
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
          Warnings and errors only
        </label>
        <span className="spacer" />
        <button
          className="button"
          onClick={() =>
            navigator.clipboard
              ?.writeText(asText())
              .then(() => setCopied('Copied'))
              .catch(() => setCopied('Copy failed'))
          }
        >
          {copied || 'Copy'}
        </button>
        <button className="button" onClick={clearLogs}>
          Clear
        </button>
      </div>
      <ul className="log">
        {shown.map((l) => (
          <li key={l.id} className={`log__entry log__entry--${l.level}`}>
            <div>
              <time>{new Date(l.time).toLocaleTimeString()}</time> <b>{l.level.toUpperCase()}</b> {l.message}
            </div>
            {l.detail && <pre>{l.detail}</pre>}
          </li>
        ))}
        {!shown.length && <li className="muted">Nothing logged.</li>}
      </ul>
    </section>
  );
}
