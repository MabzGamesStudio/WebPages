import type { ObjectRef, RegistryEntry, RegistryKind } from '../../types';
import { applyRegistryEntry, listRegistryEntries, renameRegistryEntry, setRegistryLabel, setRegistryPinned } from '../../core/registry/projectRegistry';
import { mutateActive } from '../../store/mutator';
import { currentViewIdNow } from '../../store/navigationController';
import { useActiveProject, useSelectedObjects } from '../../store/selectors';
import { Button } from '../common/Button';
import { Section } from '../common/Section';
import { TextInput } from '../common/TextInput';
import { TagStyleEditor } from './TagStyleEditor';

const KINDS: Array<{ kind: RegistryKind; title: string; empty: string; renames: boolean }> = [
  { kind: 'tag', title: 'Tags', empty: 'Tags you give to objects appear here.', renames: true },
  { kind: 'color', title: 'Colors', empty: 'Colors used by objects appear here.', renames: true },
  { kind: 'gradient', title: 'Gradients', empty: 'No gradients in use.', renames: false },
  { kind: 'font', title: 'Fonts', empty: 'No fonts in use.', renames: true },
  { kind: 'image', title: 'Images', empty: 'No images in use.', renames: false },
  { kind: 'dataKey', title: 'Data keys', empty: 'Keys of key/value data entries appear here.', renames: true },
];

const APPLY_HINT: Record<RegistryKind, string> = {
  tag: 'Add this tag to the selection',
  color: 'Use this color on the selection',
  gradient: 'Use this gradient on the selection',
  font: 'Use this font on the selection',
  image: 'Use this image on the selection',
  dataKey: '',
};

function Swatch({ entry }: { entry: RegistryEntry }) {
  if (entry.kind === 'color') return <span className="hg-swatch" style={{ background: entry.key }} aria-hidden />;
  if (entry.kind === 'font') return <span className="hg-registry__sample" style={{ fontFamily: entry.key }} aria-hidden>Aa</span>;
  return null;
}

/**
 * Everything the project uses, collected automatically: tags, colors, gradients, fonts, images and
 * data keys, with how many objects use each. Rename a value everywhere at once, apply it to the
 * selection, pin it so it stays when unused, and give tags a shared look.
 */
export function RegistryTab() {
  const registry = useActiveProject().registry;
  const selected = useSelectedObjects();
  const targets: ObjectRef[] = [...selected.nodes.map((n): ObjectRef => ({ kind: 'node', id: n.id })), ...selected.edges.map((e): ObjectRef => ({ kind: 'edge', id: e.id }))];

  const run = (label: string, recipe: Parameters<typeof mutateActive>[1]): void => mutateActive(label, recipe, { source: 'user' });

  return (
    <div className="hg-registry">
      <p className="hg-hint">Collected from your objects. Unused entries disappear unless pinned.</p>
      {KINDS.map(({ kind, title, empty, renames }) => {
        const entries = listRegistryEntries(registry, kind);
        return (
          <Section key={kind} title={`${title} (${entries.length})`} defaultOpen={kind === 'tag' && entries.length > 0}>
            {entries.length === 0 && <p className="hg-hint">{empty}</p>}
            {entries.map((entry) => (
              <details className="hg-registry__entry" key={entry.key}>
                <summary className="hg-registry__summary">
                  <Swatch entry={entry} />
                  <span className="hg-registry__name" title={entry.key}>{entry.label ?? (entry.kind === 'image' ? 'Image' : entry.key)}</span>
                  <span className="hg-badge" title="Objects using it">{entry.usageCount}</span>
                  {entry.pinned && <span className="hg-badge hg-badge--pin" title="Pinned">pinned</span>}
                </summary>
                <div className="hg-registry__body">
                  {renames ? (
                    <label className="hg-field">
                      <span className="hg-field__label">Rename everywhere</span>
                      <span className="hg-field__control">
                        <TextInput value={entry.key} onCommit={(to) => to.trim() && run(`Rename ${kind}`, (draft) => renameRegistryEntry(draft, kind, entry.key, to.trim()))} />
                      </span>
                    </label>
                  ) : (
                    <label className="hg-field">
                      <span className="hg-field__label">Label</span>
                      <span className="hg-field__control">
                        <TextInput value={entry.label ?? ''} placeholder="optional" onCommit={(text) => run('Label entry', (draft) => setRegistryLabel(draft, kind, entry.key, text.trim() === '' ? undefined : text.trim()))} />
                      </span>
                    </label>
                  )}
                  <div className="hg-row">
                    {kind !== 'dataKey' && (
                      <Button title={APPLY_HINT[kind]} disabled={targets.length === 0} onClick={() => run(`Apply ${kind}`, (draft) => applyRegistryEntry(draft, currentViewIdNow(), entry, targets))}>
                        Apply to selection
                      </Button>
                    )}
                    <Button onClick={() => run(entry.pinned ? 'Unpin' : 'Pin', (draft) => setRegistryPinned(draft, kind, entry.key, !entry.pinned))}>{entry.pinned ? 'Unpin' : 'Pin'}</Button>
                  </div>
                  {kind === 'tag' && <TagStyleEditor tag={entry.key} style={entry.style} />}
                </div>
              </details>
            ))}
          </Section>
        );
      })}
    </div>
  );
}
