import { useRef, useState } from 'react';
import { log } from '../../lib/log';

const MAX_IMAGES = 4;
const MAX_SIDE = 1536;

/** Downscales and re-encodes to JPEG, which every vision server accepts. */
async function toDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

interface Props {
  vision: boolean;
  busy: boolean;
  generatingHere: boolean;
  disabled: boolean;
  onSend: (text: string, images: string[]) => void;
  onStop: () => void;
}

export function Composer({ vision, busy, generatingHere, disabled, onSend, onStop }: Props) {
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const attached = vision ? images : [];
  const canSend = !busy && !disabled && (text.trim() !== '' || attached.length > 0);

  const add = async (files: Iterable<File>) => {
    if (!vision) return;
    setProblem('');
    for (const file of Array.from(files).filter((f) => f.type.startsWith('image/'))) {
      try {
        const url = await toDataUrl(file);
        setImages((list) => (list.length < MAX_IMAGES ? [...list, url] : list));
      } catch (e) {
        log('error', `Could not read image ${file.name}`, e);
        setProblem(`Could not read ${file.name}. Try a JPEG or PNG.`);
      }
    }
  };

  const submit = () => {
    if (!canSend) return;
    onSend(text.trim(), attached);
    setText('');
    setImages([]);
  };

  return (
    <div
      className="composer"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add(e.dataTransfer.files);
      }}
    >
      {problem && <p className="message__error">{problem}</p>}
      {attached.length > 0 && (
        <div className="composer__thumbs">
          {attached.map((src, i) => (
            <button key={i} onClick={() => setImages(images.filter((_, j) => j !== i))} title="Remove image">
              <img src={src} alt={`Attachment ${i + 1}, click to remove`} />
            </button>
          ))}
        </div>
      )}
      <textarea
        value={text}
        rows={Math.min(8, Math.max(2, text.split('\n').length))}
        placeholder="Message your model (Shift+Enter for a new line)"
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => void add(e.clipboardData.files)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="composer__actions">
        {vision && (
          <>
            <button className="button" onClick={() => picker.current?.click()}>
              Add image
            </button>
            <input
              ref={picker}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void add(e.target.files ?? []);
                e.target.value = '';
              }}
            />
          </>
        )}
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
