import { useEffect, useRef, useState } from 'react';
import { HEALTH_LABEL, useHealth, type HealthKey } from '../../lib/health';

const ORDER: HealthKey[] = ['llm', 'search', 'relay', 'tor']; // top-left, top-right, bottom-left, bottom-right

export function StatusButton() {
  const { health, recheck } = useHealth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const summary = ORDER.map((k) => `${HEALTH_LABEL[k]}: ${health[k].state === 'ok' ? 'ok' : health[k].state === 'fail' ? 'not connecting' : health[k].state === 'unset' ? 'not set up' : 'checking'}`).join(', ');

  return (
    <div className="health" ref={box}>
      <button className="button health__button" onClick={() => {
        if (!open) recheck();
        setOpen(!open);
      }} aria-label={`Connection status. ${summary}`} aria-expanded={open} title={summary}>
        <span className="health__dots" aria-hidden>
          {ORDER.map((k) => (
            <i key={k} className={`dot dot--${k} dot--${health[k].state}`} />
          ))}
        </span>
      </button>
      {open && (
        <div className="health__panel" role="dialog" aria-label="Connection status">
          <ul>
            {ORDER.map((k) => (
              <li key={k}>
                <i className={`dot dot--${k} dot--${health[k].state}`} />
                <div>
                  <strong>{HEALTH_LABEL[k]}</strong>
                  <small>{health[k].detail}</small>
                </div>
              </li>
            ))}
          </ul>
          <button className="button" onClick={recheck}>
            Check again
          </button>
          <a href="#/settings">Settings</a>
        </div>
      )}
    </div>
  );
}
