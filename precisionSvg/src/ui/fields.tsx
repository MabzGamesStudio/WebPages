import { ReactNode, useState } from 'react';
import { evaluate } from '../geom/expr';
import { useStore } from '../model/store';
import { fmt } from '../io/svgExport';

interface DraftProps {
  value: string;
  onCommit: (text: string) => boolean;
  step?: (dir: number) => void;
  label: string;
  multiline?: boolean;
}

/** Text input that only commits when the user actually edits, so display rounding never alters geometry. */
function DraftInput({ value, onCommit, step, label, multiline }: DraftProps) {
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
    className: bad ? 'bad' : '',
    value: text ?? value,
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: done,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !(multiline && e.shiftKey)) { e.preventDefault(); done(); }
      if (e.key === 'Escape') { setText(null); setBad(false); }
      if (step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        setText(null);
        step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
      }
    },
  };
  return multiline ? <textarea rows={2} {...props} /> : <input {...props} />;
}

export function NumberField({ label, value, onChange, min, max, unit }: {
  label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; unit?: string;
}) {
  const precision = useStore((s) => s.settings.precision);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <label className="field">
      <span>{label}{unit ? <i>{unit}</i> : null}</span>
      <DraftInput
        label={label}
        value={fmt(value, precision)}
        onCommit={(t) => {
          const n = evaluate(t);
          if (n === null) return false;
          onChange(clamp(n));
          return true;
        }}
        step={(d) => onChange(clamp(value + d))}
      />
    </label>
  );
}

export function TextField({ label, value, onChange, multiline, validate }: {
  label: string; value: string; onChange: (s: string) => void; multiline?: boolean; validate?: (s: string) => boolean;
}) {
  return (
    <label className="field wide">
      <span>{label}</span>
      <DraftInput label={label} value={value} multiline={multiline}
        onCommit={(t) => { if (validate && !validate(t)) return false; onChange(t); return true; }} />
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </label>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (b: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <div className="color">
      <input type="color" aria-label={`${label} picker`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
      <DraftInput label={`${label} hex`} value={value} onCommit={(t) => {
        const hex = t.trim().replace(/^#?/, '#').replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3').toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(hex)) return false;
        onChange(hex);
        return true;
      }} />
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
