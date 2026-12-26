interface SelectProps<T extends string> {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange(value: T): void;
}

export function Select<T extends string>({ value, options, onChange }: SelectProps<T>) {
  return (
    <select className="hg-input hg-input--select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
