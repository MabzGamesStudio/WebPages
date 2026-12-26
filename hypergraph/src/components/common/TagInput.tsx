import { useId, useState } from 'react';
import { useActiveProject } from '../../store/selectors';
import { listRegistryEntries } from '../../core/registry/projectRegistry';

interface TagInputProps {
  tags: string[];
  onChange(tags: string[]): void;
  disabled?: boolean;
}

/**
 * Chip input with autocomplete from the project registry's tags. New tags typed here are
 * added to the registry automatically by the mutation post-processor (no extra call needed).
 * Enter or comma adds a tag, Backspace on an empty field takes the last one off.
 */
export function TagInput({ tags, onChange, disabled }: TagInputProps) {
  const listId = useId();
  const registry = useActiveProject().registry;
  const [text, setText] = useState('');

  const add = (raw: string): void => {
    const tag = raw.trim();
    setText('');
    if (tag !== '' && !tags.includes(tag)) onChange([...tags, tag]);
  };

  return (
    <div className="hg-tag-input">
      {tags.map((tag) => (
        <span key={tag} className="hg-tag">
          {tag}
          {!disabled && (
            <button type="button" className="hg-tag__remove" aria-label={`Remove tag ${tag}`} onClick={() => onChange(tags.filter((t) => t !== tag))}>
              ×
            </button>
          )}
        </span>
      ))}
      <input
        className="hg-tag-input__field"
        type="text"
        value={text}
        list={listId}
        disabled={disabled}
        placeholder={tags.length === 0 ? 'Add tag…' : ''}
        aria-label="Add tag"
        onChange={(e) => {
          const value = e.target.value;
          if (value.endsWith(',')) add(value.slice(0, -1));
          else setText(value);
        }}
        onBlur={() => add(text)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(text);
          } else if (e.key === 'Backspace' && text === '' && tags.length > 0) {
            onChange(tags.slice(0, -1));
          }
        }}
      />
      <datalist id={listId}>
        {listRegistryEntries(registry, 'tag')
          .filter((entry) => !tags.includes(entry.key))
          .map((entry) => (
            <option key={entry.key} value={entry.key} />
          ))}
      </datalist>
    </div>
  );
}
