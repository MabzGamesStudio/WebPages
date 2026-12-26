import { useId, type ReactNode } from 'react';

interface FieldProps {
  label: string;
  /** Shown when a multi-selection has differing values for this field. */
  mixed?: boolean;
  /**
   * For fields that hold buttons or several unrelated controls. A <label> attaches to the first
   * control inside it (it would become that button's name, and clicking the text would press it),
   * so these render a plain group that is named by its label instead.
   */
  group?: boolean;
  children: ReactNode;
}

export function Field({ label, mixed = false, group = false, children }: FieldProps) {
  const labelId = useId();
  const className = `hg-field${mixed ? ' is-mixed' : ''}`;
  if (group) {
    return (
      <div className={className} role="group" aria-labelledby={labelId}>
        <span className="hg-field__label" id={labelId}>{label}</span>
        <span className="hg-field__control">{children}</span>
      </div>
    );
  }
  return (
    <label className={className}>
      <span className="hg-field__label">{label}</span>
      <span className="hg-field__control">{children}</span>
    </label>
  );
}
