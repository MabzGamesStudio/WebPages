import type { GraphEdge, GraphObject, Vec2 } from '../../types';
import { currentViewIdNow } from '../../store/navigationController';
import { useCurrentView } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { deepEqual } from '../../utils/deepMerge';
import { Checkbox } from '../common/Checkbox';
import { Field } from '../common/Field';
import { PairInput } from '../common/PairInput';
import { Section } from '../common/Section';
import { Select } from '../common/Select';
import { TagInput } from '../common/TagInput';
import { TextInput } from '../common/TextInput';
import { InfoVisibilityEditor } from './InfoVisibilityEditor';
import type { InspectorTabProps } from './selectionTypes';
import { SubgraphField } from './SubgraphField';
import { useEdit } from './useEdit';
import { updateEdge } from '../../core/model/mutations';
import { arrangeSelection } from '../../app/actions';
import { hotkeyTitle } from '../../app/hotkeys';
import { Button } from '../common/Button';

const allEqual = <T,>(values: T[]): boolean => values.every((v) => deepEqual(v, values[0]));

/** Tags every selected object has: what a multi-selection shows, so removing one removes it everywhere. */
const commonTags = (objects: GraphObject[]): string[] => objects[0].tags.filter((tag) => objects.every((o) => o.tags.includes(tag)));

/**
 * Identity and structure of the selection: id, name, tags, position, edge endpoints, subgraph,
 * locked/hidden, and what the view-mode info panel may show. With several objects selected,
 * id and position are hidden and the rest applies to all of them.
 */
export function MetadataTab({ selection }: InspectorTabProps) {
  const edit = useEdit(selection);
  const view = useCurrentView();
  const nameFocusRequested = useUiStore((s) => s.nameFocusRequested);
  const objects: GraphObject[] = [...selection.nodes, ...selection.edges];
  const first = objects[0];
  if (!first) return null;
  const single = objects.length === 1;
  const hasPortal = selection.nodes.some((n) => n.portal);
  const common = commonTags(objects);
  const nodeOptions = Object.values(view?.nodes ?? {}).map((n) => ({ value: n.id, label: n.name || n.id }));

  const setTags = (next: string[]): void => {
    const added = next.filter((tag) => !common.includes(tag));
    const removed = common.filter((tag) => !next.includes(tag));
    edit.each('Edit tags', (object) => {
      const kept = object.tags.filter((tag) => !removed.includes(tag));
      object.tags = [...kept, ...added.filter((tag) => !kept.includes(tag))];
    });
  };

  const repoint = (edge: GraphEdge, end: 'tail' | 'head', nodeId: string): void =>
    edit.run(`Change edge ${end === 'tail' ? 'start' : 'end'}`, (draft) => updateEdge(draft, currentViewIdNow(), edge.id, { [end]: nodeId }));

  return (
    <div className="hg-metadata">
      <Section title="Identity">
        {single && (
          <Field label="Id">
            <code className="hg-id" title="Unique, cannot be changed">{first.id}</code>
          </Field>
        )}
        <Field label="Name" mixed={!allEqual(objects.map((o) => o.name))}>
          <TextInput
            value={allEqual(objects.map((o) => o.name)) ? first.name : ''}
            placeholder={allEqual(objects.map((o) => o.name)) ? '' : 'Mixed'}
            disabled={hasPortal}
            focusRequest={nameFocusRequested}
            onFocusHandled={() => useUiStore.getState().nameFocusHandled()}
            onCommit={(name) => edit.both('Rename', { name }, 'name')}
          />
        </Field>
        {hasPortal && <p className="hg-hint">Portal nodes are managed automatically: their names follow what they stand for and they cannot be deleted.</p>}
        <Field label="Tags">
          <TagInput tags={common} onChange={setTags} />
        </Field>
        {!single && objects.some((o) => o.tags.length !== common.length) && <p className="hg-hint">Only tags shared by everything selected are listed.</p>}
      </Section>

      {single && (
        <Section title={first.kind === 'node' ? 'Position' : 'Badge position'}>
          {first.kind === 'node' ? (
            <Field label="Center">
              <PairInput
                a={first.position.x}
                b={first.position.y}
                labels={['x', 'y']}
                onChange={(x, y) => edit.both('Move', { position: { x, y } satisfies Vec2 }, 'position')}
              />
            </Field>
          ) : (
            <>
              <Field label="Placement">
                <Select
                  value={first.badgePlacement}
                  options={[
                    { value: 'auto', label: 'Along the edge' },
                    { value: 'manual', label: 'Fixed point' },
                  ]}
                  onChange={(badgePlacement) => edit.objects('Change badge placement', { edge: { badgePlacement, position: first.position } })}
                />
              </Field>
              {first.badgePlacement === 'manual' && (
                <Field label="Point">
                  <PairInput a={first.position.x} b={first.position.y} labels={['x', 'y']} onChange={(x, y) => edit.both('Move badge', { position: { x, y } }, 'position')} />
                </Field>
              )}
            </>
          )}
        </Section>
      )}

      {single && first.kind === 'edge' && (
        <Section title="Connects">
          <Field label="From">
            <Select value={first.tail} options={nodeOptions} onChange={(id) => repoint(first, 'tail', id)} />
          </Field>
          <Field label="To">
            <Select value={first.head} options={nodeOptions} onChange={(id) => repoint(first, 'head', id)} />
          </Field>
        </Section>
      )}

      <Section title="Order">
        <Field label="Layer" group>
          <div className="hg-row">
            <Button onClick={() => arrangeSelection('front')} title={hotkeyTitle('arrange.front')}>Front</Button>
            <Button onClick={() => arrangeSelection('forward')} title={hotkeyTitle('arrange.forward')}>Forward</Button>
            <Button onClick={() => arrangeSelection('backward')} title={hotkeyTitle('arrange.backward')}>Backward</Button>
            <Button onClick={() => arrangeSelection('back')} title={hotkeyTitle('arrange.back')}>Back</Button>
          </div>
        </Field>
      </Section>

      <Section title="Subgraph">
        <SubgraphField selection={selection} />
      </Section>

      <Section title="State">
        <Field label="Locked" mixed={!allEqual(objects.map((o) => o.locked))}>
          <Checkbox checked={first.locked} mixed={!allEqual(objects.map((o) => o.locked))} onChange={(locked) => edit.both('Lock', { locked })} label="Cannot be moved in edit mode" />
        </Field>
        <Field label="Hidden" mixed={!allEqual(objects.map((o) => o.hidden))}>
          <Checkbox checked={first.hidden} mixed={!allEqual(objects.map((o) => o.hidden))} onChange={(hidden) => edit.both('Hide', { hidden })} label="Hidden in view mode (faint while editing)" />
        </Field>
      </Section>

      <Section title="Info panel" defaultOpen={false}>
        <InfoVisibilityEditor selection={selection} />
      </Section>
    </div>
  );
}
