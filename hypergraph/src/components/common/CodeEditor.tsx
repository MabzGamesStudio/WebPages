import type { KeyboardEvent } from 'react';

interface CodeEditorProps {
  value: string;
  onChange(source: string): void;
  /** Syntax error from core/scripting/scriptSandbox.checkSyntax, shown under the editor. */
  error?: string | null;
  rows?: number;
}

const INDENT = '  ';

/**
 * Monospace JavaScript editor (a plain textarea with the few things code needs): Tab indents and
 * Shift+Tab outdents the selected lines, Enter keeps the indentation of the line above, and Escape
 * leaves the field so the keyboard is never trapped in it.
 */
export function CodeEditor({ value, onChange, error, rows = 10 }: CodeEditorProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    const el = e.currentTarget;
    const { selectionStart: start, selectionEnd: end } = el;
    const edit = (next: string, from: number, to: number): void => {
      e.preventDefault();
      onChange(next);
      requestAnimationFrame(() => el.setSelectionRange(from, to));
    };

    if (e.key === 'Escape') return void el.blur();

    if (e.key === 'Tab') {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      if (start === end && !e.shiftKey) return edit(value.slice(0, start) + INDENT + value.slice(end), start + INDENT.length, start + INDENT.length);
      const lineEnd = end;
      const block = value.slice(lineStart, lineEnd);
      const lines = block.split('\n');
      if (e.shiftKey) {
        const stripped = lines.map((line) => (line.startsWith(INDENT) ? line.slice(INDENT.length) : line.replace(/^ /, '')));
        const removedFirst = lines[0].length - stripped[0].length;
        const removed = lines.reduce((sum, line, i) => sum + line.length - stripped[i].length, 0);
        return edit(value.slice(0, lineStart) + stripped.join('\n') + value.slice(lineEnd), Math.max(lineStart, start - removedFirst), end - removed);
      }
      const indented = lines.map((line) => INDENT + line);
      return edit(value.slice(0, lineStart) + indented.join('\n') + value.slice(lineEnd), start + INDENT.length, end + INDENT.length * lines.length);
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const indent = /^[ \t]*/.exec(value.slice(lineStart, start))?.[0] ?? '';
      const extra = value.slice(lineStart, start).trimEnd().endsWith('{') ? INDENT : '';
      const insert = `\n${indent}${extra}`;
      edit(value.slice(0, start) + insert + value.slice(end), start + insert.length, start + insert.length);
    }
  };

  return (
    <div className="hg-code-editor">
      <textarea
        className={`hg-code-editor__input${error ? ' has-error' : ''}`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={rows}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {error && <p className="hg-code-editor__error" role="alert">{error}</p>}
    </div>
  );
}
