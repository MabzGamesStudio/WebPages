import { useEffect, useRef, useState } from 'react';

interface TextInputProps {
  value: string;
  onCommit(value: string): void;
  placeholder?: string;
  disabled?: boolean;
  multiline?: boolean;
  /** While true, take the focus and select the text (a double click asked for a rename); then `onFocusHandled` is called so the request is spent. */
  focusRequest?: boolean;
  onFocusHandled?(): void;
  list?: string;
  monospace?: boolean;
}

/** Text field that commits on Enter or blur (Escape reverts), so a rename is one undo step, not one per letter. */
export function TextInput({ value, onCommit, placeholder, disabled, multiline = false, list, monospace = false, focusRequest = false, onFocusHandled }: TextInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(null), [value]);
  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    input.current?.select();
    onFocusHandled?.();
    // only a new request matters; the callback is allowed to change between renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  const commit = (text: string): void => {
    setDraft(null);
    if (text !== value) onCommit(text);
  };
  const className = `hg-input${monospace ? ' hg-input--mono' : ''}`;

  if (multiline) {
    return (
      <textarea
        className={`${className} hg-input--multiline`}
        value={draft ?? value}
        placeholder={placeholder}
        disabled={disabled}
        rows={3}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
      />
    );
  }
  return (
    <input
      className={className}
      type="text"
      value={draft ?? value}
      placeholder={placeholder}
      disabled={disabled}
      list={list}
      ref={input}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(e.currentTarget.value);
        if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}
