import { useEffect, useRef } from 'react';

interface CheckboxProps {
  checked: boolean;
  onChange(checked: boolean): void;
  label?: string;
  disabled?: boolean;
  /** A multi-selection whose objects differ: shows the dash state until clicked. */
  mixed?: boolean;
}

export function Checkbox({ checked, onChange, label, disabled, mixed = false }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="hg-checkbox">
      <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label && <span>{label}</span>}
    </label>
  );
}
