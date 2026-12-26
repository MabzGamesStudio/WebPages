import type { InfoFieldKey, InfoPanelConfig } from '../../types';
import { useActiveProject } from '../../store/selectors';
import { Checkbox } from '../common/Checkbox';
import type { InspectorTabProps } from './selectionTypes';
import { useEdit } from './useEdit';

const FIELDS: Array<{ key: InfoFieldKey; label: string }> = [
  { key: 'id', label: 'Id' },
  { key: 'name', label: 'Name' },
  { key: 'tags', label: 'Tags' },
  { key: 'subgraph', label: 'Subgraph' },
  { key: 'position', label: 'Position' },
  { key: 'adjacency', label: 'Connections' },
  { key: 'data', label: 'Data' },
];

/**
 * What the info panel in view mode may show for the selected object(s). "Use project default"
 * stores null; otherwise the object keeps its own list of fields (and, under "Data", which of its
 * data entries are shown).
 */
export function InfoVisibilityEditor({ selection }: InspectorTabProps) {
  const edit = useEdit(selection);
  const defaults = useActiveProject().settings.infoPanelDefaults;
  const objects = [...selection.nodes, ...selection.edges];
  const first = objects[0];
  if (!first) return null;
  const usesDefault = objects.every((o) => o.info === null);
  const configOf = (object: typeof first): InfoPanelConfig => object.info ?? defaults[object.kind];
  const config = configOf(first);
  const single = objects.length === 1 ? first : null;

  const save = (next: InfoPanelConfig): void =>
    edit.each('Edit info panel', (object) => {
      object.info = { fields: [...next.fields], dataEntryIds: [...next.dataEntryIds] };
    });

  return (
    <section className="hg-info-visibility">
      <Checkbox
        checked={usesDefault}
        label="Use project default"
        onChange={(on) => (on ? edit.each('Reset info panel', (object) => void (object.info = null)) : save(config))}
      />
      {!usesDefault && (
        <div className="hg-checklist">
          {FIELDS.map(({ key, label }) => (
            <Checkbox
              key={key}
              checked={config.fields.includes(key)}
              label={label}
              onChange={(on) => save({ ...config, fields: on ? [...config.fields, key] : config.fields.filter((f) => f !== key) })}
            />
          ))}
          {single && config.fields.includes('data') && single.data.length > 0 && (
            <div className="hg-checklist hg-checklist--nested">
              <p className="hg-hint">Data entries shown:</p>
              {single.data.map((entry) => (
                <Checkbox
                  key={entry.id}
                  checked={config.dataEntryIds.includes(entry.id)}
                  label={entry.name || entry.id}
                  onChange={(on) => save({ ...config, dataEntryIds: on ? [...config.dataEntryIds, entry.id] : config.dataEntryIds.filter((id) => id !== entry.id) })}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
