import type { ZoomScaling } from '../../../types';
import { Checkbox } from '../../common/Checkbox';
import { Field } from '../../common/Field';

interface ZoomScalingEditorProps {
  value: ZoomScaling;
  onChange(patch: Partial<ZoomScaling>): void;
  /** Edges have no image of their own; the badge image follows `image`. */
  parts?: Array<keyof ZoomScaling>;
}

const LABELS: Record<keyof ZoomScaling, string> = { shape: 'Shape', text: 'Text', image: 'Image', line: 'Line' };

/** Four toggles (shape, text, image, line): scale with zoom (default on) or keep constant screen size. */
export function ZoomScalingEditor({ value, onChange, parts = ['shape', 'text', 'image', 'line'] }: ZoomScalingEditorProps) {
  return (
    <>
      <p className="hg-hint">Checked parts grow and shrink with the zoom. Unchecked ones keep their size on the screen.</p>
      {parts.map((part) => (
        <Field key={part} label={LABELS[part]}>
          <Checkbox checked={value[part]} onChange={(on) => onChange({ [part]: on })} label="Scales with zoom" />
        </Field>
      ))}
    </>
  );
}
