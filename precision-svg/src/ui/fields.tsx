import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { evaluate } from '../geom/expr';
import { useStore } from '../model/store';
import * as store from '../model/store';
import { fmt } from '../io/svgExport';

/** Where a field's lock is stored. Fields take a key `k` relative to the surrounding scope. */
export interface LockScope { locked: (k: string) => boolean; toggle: (k: string) => void; keys: () => string[] }

const toggled = (list: string[] = [], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

/** Default scope: settings and new-object style, keyed by their path in the state. */
function useSettingsScope(): LockScope {
  const locked = useStore((s) => s.settings.locked);
  return {
    locked: (k) => locked.includes(k),
    keys: () => locked,
    toggle: (k) => { const s = store.get().settings; store.set({ settings: { ...s, locked: toggled(s.locked, k) } }); },
  };
}
const ScopeContext = createContext<LockScope | null>(null);
const PrefixContext = createContext('');

export const Prefix = ({ value, children }: { value: string; children: ReactNode }) => {
  const outer = useContext(PrefixContext);
  return <PrefixContext.Provider value={outer + value}>{children}</PrefixContext.Provider>;
};
export const Scope = ScopeContext.Provider;

export function useLock(k?: string, onLock?: () => void) {
  const scoped = useContext(ScopeContext);
  const fallback = useSettingsScope();
  const prefix = useContext(PrefixContext);
  const scope = scoped ?? fallback;
  const key = k === undefined ? undefined : prefix + k;
  const locked = key !== undefined && scope.locked(key);
  const button = key === undefined ? null : (
    <button type="button" className={`lock${locked ? ' on' : ''}`} aria-pressed={locked}
      aria-label={locked ? 'Unlock value' : 'Lock value'} title={locked ? 'Locked. Click to unlock.' : 'Lock this value'}
      onClick={() => { if (!locked) onLock?.(); scope.toggle(key); }}>
      <svg viewBox="0 0 16 16" aria-hidden>
        <rect x="3" y="7" width="10" height="7" rx="1.5" />
        <path d={locked ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V5a3 3 0 0 1 5.8-1'} />
      </svg>
    </button>
  );
  return { locked, button };
}

/**
 * Removing item i of a list shifts later items, so it is blocked while item i or
 * any later one holds a lock. Returns a test taking the list's key and index.
 */
export function useLockedFrom(count: number) {
  const scoped = useContext(ScopeContext);
  const fallback = useSettingsScope();
  const prefix = useContext(PrefixContext);
  const keys = (scoped ?? fallback).keys();
  return (list: string, i: number) =>
    keys.some((key) => Array.from({ length: Math.max(0, count - i) }, (_, n) => `${prefix}${list}${i + n}.`).some((p) => key.startsWith(p)));
}

interface DraftProps {
  value: string;
  onCommit: (text: string) => boolean;
  step?: (dir: number) => void;
  label: string;
  multiline?: boolean;
  disabled?: boolean;
}

/** Text input that only commits when the user actually edits, so display rounding never alters geometry. */
function DraftInput({ value, onCommit, step, label, multiline, disabled }: DraftProps) {
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const done = () => {
    if (text !== null && text !== value) {
      if (!onCommit(text)) { setBad(true); return; }
    }
    setText(null);
    setBad(false);
  };
  const props = {
    'aria-label': label,
    disabled,
    className: bad ? 'bad' : '',
    value: text ?? value,
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: done,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // Multi-line fields keep Enter for new lines; Ctrl/⌘+Enter applies.
      if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); done(); }
      if (e.key === 'Escape') { setText(null); setBad(false); }
      if (step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        setText(null);
        step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
      }
    },
  };
  return multiline ? <textarea rows={Math.min(8, Math.max(3, (text ?? value).split('\n').length + 1))} {...props} /> : <input inputMode="text" {...props} />;
}

/** Drag a label left or right to change its number; the whole drag is one undo step. */
function useScrub(value: number, step: number, apply: (n: number) => void, disabled: boolean) {
  const latest = useRef(apply);
  latest.current = apply;
  const drag = useRef<{ x: number; last: number; total: number; from: number; active: boolean } | null>(null);
  const end = () => {
    if (drag.current?.active) store.endGesture();
    drag.current = null;
  };
  useEffect(() => end, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, last: e.clientX, total: 0, from: value, active: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.active) {
        if (Math.abs(e.clientX - d.x) < 3) return;
        d.active = true;
        d.last = d.x;
        store.beginGesture();
      }
      // Accumulate so that holding Shift or Alt changes speed without a jump.
      d.total += (e.clientX - d.last) * step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      d.last = e.clientX;
      latest.current(Number((d.from + d.total).toFixed(9)));
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

export function NumberField({ label, value, onChange, min, max, unit, k, step, onLock }: {
  label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; unit?: string;
  k?: string; step?: number; onLock?: () => void;
}) {
  const precision = useStore((s) => s.settings.precision);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const lock = useLock(k, onLock);
  const unitStep = step ?? (min === 0 && max === 1 ? 0.01 : 1);
  const scrub = useScrub(value, unitStep, (n) => onChange(clamp(n)), lock.locked);
  return (
    <div className="field">
      <div className="caption">
        <span className={lock.locked ? '' : 'scrub'} title={lock.locked ? undefined : 'Drag left or right to change'} {...scrub}>
          {label}{unit ? <i>{unit}</i> : null}
        </span>
        {lock.button}
      </div>
      <DraftInput
        label={label}
        value={fmt(value, precision)}
        disabled={lock.locked}
        onCommit={(t) => {
          const n = evaluate(t);
          if (n === null) return false;
          onChange(clamp(n));
          return true;
        }}
        step={(d) => onChange(clamp(value + d * unitStep))}
      />
    </div>
  );
}

export function TextField({ label, value, onChange, multiline, validate, k }: {
  label: string; value: string; onChange: (s: string) => void; multiline?: boolean; validate?: (s: string) => boolean; k?: string;
}) {
  const lock = useLock(k);
  return (
    <div className="field wide">
      <div className="caption"><span>{label}</span>{lock.button}</div>
      <DraftInput label={label} value={value} multiline={multiline} disabled={lock.locked}
        onCommit={(t) => { if (validate && !validate(t)) return false; onChange(t); return true; }} />
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange, k }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void; k?: string;
}) {
  const lock = useLock(k);
  return (
    <div className="field">
      <div className="caption"><span>{label}</span>{lock.button}</div>
      <select aria-label={label} value={value} disabled={lock.locked} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </div>
  );
}

export function Check({ label, checked, onChange, k }: { label: string; checked: boolean; onChange: (b: boolean) => void; k?: string }) {
  const lock = useLock(k);
  return (
    <div className="check">
      <label>
        <input type="checkbox" checked={checked} disabled={lock.locked} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      {lock.button}
    </div>
  );
}

export function Color({ label, value, onChange, k }: { label: string; value: string; onChange: (c: string) => void; k?: string }) {
  const lock = useLock(k);
  return (
    <div className="color">
      <input type="color" aria-label={`${label} picker`} disabled={lock.locked} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
      <DraftInput label={`${label} hex`} value={value} disabled={lock.locked} onCommit={(t) => {
        const hex = t.trim().replace(/^#?/, '#').replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3').toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(hex)) return false;
        onChange(hex);
        return true;
      }} />
      {lock.button}
    </div>
  );
}

export function Section({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="grid">{children}</div>
    </details>
  );
}
