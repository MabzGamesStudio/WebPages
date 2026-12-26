import { useRef } from 'react';
import type { ImageBackground } from '../../../types';
import { notify } from '../../../store/notificationStore';
import { Button } from '../../common/Button';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';

interface ImageEditorProps {
  value: ImageBackground;
  onChange(patch: Partial<ImageBackground>): void;
}

/** Pictures are stored inside the project (as data URIs), so a file can only be this large. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function readAsDataUri(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

/** Image background: pick a file (stored in the project) or give an address; fit and opacity. */
export function ImageEditor({ value, onChange }: ImageEditorProps) {
  const input = useRef<HTMLInputElement>(null);
  const isData = value.src?.startsWith('data:') ?? false;

  const pick = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return void notify.error('That file is not an image.');
    if (file.size > MAX_IMAGE_BYTES) return void notify.error('That image is larger than 2 MB. Use a smaller one, or link to it by address.');
    try {
      onChange({ src: await readAsDataUri(file) });
    } catch (error) {
      notify.error(`Could not read the image: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <>
      <Field label="Image" group>
        <span className="hg-stack">
          <span className="hg-row">
            <Button onClick={() => input.current?.click()}>Choose file…</Button>
            {value.src && <Button variant="ghost" onClick={() => onChange({ src: null })}>Remove</Button>}
          </span>
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <TextInput
            monospace
            value={isData ? '(embedded image)' : (value.src ?? '')}
            placeholder="…or an address (https://…)"
            disabled={isData}
            onCommit={(src) => onChange({ src: src.trim() === '' ? null : src.trim() })}
          />
        </span>
      </Field>
      {value.src && (
        <>
          <Field label="Fit">
            <Select
              value={value.fit}
              options={[
                { value: 'cover', label: 'Cover' },
                { value: 'contain', label: 'Contain' },
                { value: 'stretch', label: 'Stretch' },
              ]}
              onChange={(fit) => onChange({ fit })}
            />
          </Field>
          <Field label="Opacity">
            <NumberInput value={value.opacity} min={0} max={1} step={0.1} onChange={(opacity) => onChange({ opacity })} />
          </Field>
        </>
      )}
    </>
  );
}
