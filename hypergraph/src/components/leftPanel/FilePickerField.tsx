import { useState } from 'react';
import { describeFileValue } from '../../core/presets/fileValues';
import { pickCodeFolderValue, pickPixelImageValue } from '../../platform/codeFolder';
import { notify } from '../../store/notificationStore';
import { Button } from '../common/Button';

interface FilePickerFieldProps {
  source: 'codeFolder' | 'image';
  value: string;
  onChange(value: string): void;
}

/** The control for a `file` preset field: choose, see what is chosen, clear. */
export function FilePickerField({ source, value, onChange }: FilePickerFieldProps) {
  const [busy, setBusy] = useState(false);

  const choose = async (): Promise<void> => {
    setBusy(true);
    try {
      const picked = await (source === 'codeFolder' ? pickCodeFolderValue() : pickPixelImageValue());
      if (picked !== null) onChange(picked);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Could not read that.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="hg-file-field">
      <span className="hg-row">
        <Button onClick={() => void choose()} disabled={busy}>
          {busy ? 'Reading…' : source === 'codeFolder' ? 'Choose folder…' : 'Choose image…'}
        </Button>
        {value !== '' && (
          <Button variant="ghost" onClick={() => onChange('')}>
            Clear
          </Button>
        )}
      </span>
      <small>{describeFileValue(value)}</small>
    </span>
  );
}
