import { useLayoutEffect, useRef, useState } from 'react';

interface Props {
  images: string[];
  canAttach: boolean;
  problem: string;
  busy: boolean;
  generatingHere: boolean;
  disabled: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onFiles: (files: Iterable<File>) => void;
  onRemoveImage: (index: number) => void;
}

export function Composer({ images, canAttach, problem, busy, generatingHere, disabled, onSend, onStop, onFiles, onRemoveImage }: Props) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && !disabled && (text.trim() !== '' || images.length > 0);

  // Grows with the text, up to half the window height, then scrolls.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const max = Math.floor(window.innerHeight / 2);
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [text]);

  const submit = () => {
    if (!canSend) return;
    onSend(text.trim());
    setText('');
  };

  return (
    <div
      className="composer"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onFiles(e.dataTransfer.files);
      }}
    >
      {problem && <p className="message__error">{problem}</p>}
      {images.length > 0 && (
        <div className="composer__thumbs">
          {images.map((src, i) => (
            <button key={i} onClick={() => onRemoveImage(i)} title="Remove image">
              <img src={src} alt={`Attachment ${i + 1}, click to remove`} />
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={field}
        value={text}
        placeholder="Message your model. Enter adds a new line; use Send (or Ctrl/Cmd+Enter) to send."
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          if (canAttach && e.clipboardData.files.length) onFiles(e.clipboardData.files);
        }}
        onKeyDown={(e) => {
          // Enter is a normal new line. Only Ctrl/Cmd+Enter sends.
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="composer__actions">
        <span className="spacer" />
        {generatingHere ? (
          <button className="button button--danger" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button className="button button--primary" onClick={submit} disabled={!canSend}>
            Send
          </button>
        )}
      </div>
    </div>
  );
}
