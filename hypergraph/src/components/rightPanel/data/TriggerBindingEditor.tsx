import { useMemo } from 'react';
import type { GraphObject, JsonValue, ScriptDataEntry, TriggerAction, TriggerBinding, TriggerSource } from '../../../types';
import { createStyleResolver } from '../../../core/appearance/resolve';
import { useActiveProject } from '../../../store/selectors';
import { Checkbox } from '../../common/Checkbox';
import { Field } from '../../common/Field';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import { formatLoose, parseLoose } from './jsonText';

interface TriggerBindingEditorProps {
  owner: GraphObject;
  binding: TriggerBinding;
  onChange(binding: TriggerBinding): void;
}

/** Event names already used somewhere in the project, offered while typing so they are spelled the same. */
function useEventNames(): string[] {
  const project = useActiveProject();
  return useMemo(() => {
    const names = new Set<string>(['reset', 'tick']);
    for (const view of Object.values(project.views)) {
      for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
        for (const entry of object.data) {
          if (entry.kind !== 'trigger') continue;
          if ('event' in entry.binding.source) names.add(entry.binding.source.event);
          if (entry.binding.action.kind === 'emit') names.add(entry.binding.action.event);
        }
      }
    }
    for (const trigger of project.settings.globalTriggers) names.add(trigger.event);
    for (const button of project.settings.globalButtons) names.add(button.event);
    return [...names].sort();
  }, [project]);
}

const SOURCES: Array<{ value: TriggerSource['kind']; label: string }> = [
  { value: 'click', label: 'This is clicked' },
  { value: 'viewEnter', label: 'The view opens' },
  { value: 'button', label: 'One of its buttons is clicked' },
  { value: 'global', label: 'A global event happens' },
  { value: 'adjacentNode', label: 'A connected node emits an event' },
  { value: 'adjacentEdge', label: 'A connected edge emits an event' },
];

const ACTIONS: Array<{ value: TriggerAction['kind']; label: string }> = [
  { value: 'runScript', label: 'Run a script' },
  { value: 'emit', label: 'Emit an event' },
  { value: 'playAnimation', label: 'Play an animation' },
  { value: 'enterSubgraph', label: 'Go into its subgraph' },
];

/**
 * "When <source>, do <action>". Scripts, buttons and animations are chosen from what the owner
 * actually has, so a binding cannot point at something that is not there.
 */
export function TriggerBindingEditor({ owner, binding, onChange }: TriggerBindingEditorProps) {
  const project = useActiveProject();
  const events = useEventNames();
  const listId = `events-${owner.id}`;
  const { source, action } = binding;
  const scripts = owner.data.filter((e): e is ScriptDataEntry => e.kind === 'script');
  const animations = useMemo(() => {
    const styles = createStyleResolver(project);
    return (owner.kind === 'node' ? styles.node(owner) : styles.edge(owner)).animations;
  }, [project, owner]);
  const set = (patch: Partial<TriggerBinding>): void => onChange({ ...binding, ...patch });

  const changeSource = (kind: TriggerSource['kind']): void => {
    if (kind === source.kind) return;
    if (kind === 'click' || kind === 'viewEnter') set({ source: { kind } });
    else if (kind === 'button') set({ source: { kind, buttonId: owner.buttons[0]?.id ?? '' } });
    else set({ source: { kind, event: 'event' } });
  };

  const changeAction = (kind: TriggerAction['kind']): void => {
    if (kind === action.kind) return;
    if (kind === 'runScript') set({ action: { kind, scriptEntryId: scripts[0]?.id ?? '' } });
    else if (kind === 'emit') set({ action: { kind, event: 'event', scope: 'global' } });
    else if (kind === 'playAnimation') set({ action: { kind, animationId: animations[0]?.id ?? '' } });
    else set({ action: { kind } });
  };

  return (
    <>
      <datalist id={listId}>{events.map((name) => <option key={name} value={name} />)}</datalist>
      <Field label="Enabled">
        <Checkbox checked={binding.enabled} onChange={(enabled) => set({ enabled })} />
      </Field>

      <Field label="When">
        <Select value={source.kind} options={SOURCES} onChange={changeSource} />
      </Field>
      {(source.kind === 'global' || source.kind === 'adjacentNode' || source.kind === 'adjacentEdge') && (
        <Field label="Event">
          <TextInput value={source.event} list={listId} onCommit={(event) => event.trim() && set({ source: { ...source, event: event.trim() } })} />
        </Field>
      )}
      {(source.kind === 'adjacentNode' || source.kind === 'adjacentEdge') && (
        <Field label="Only tagged">
          <TextInput
            value={(source.tags ?? []).join(', ')}
            placeholder="any (or comma separated tags)"
            onCommit={(text) => {
              const tags = text.split(',').map((t) => t.trim()).filter(Boolean);
              set({ source: tags.length > 0 ? { ...source, tags } : { kind: source.kind, event: source.event } });
            }}
          />
        </Field>
      )}
      {source.kind === 'button' && (
        <Field label="Button">
          {owner.buttons.length === 0 ? (
            <span className="hg-hint">No buttons yet. Add one under Appearance → Buttons.</span>
          ) : (
            <Select
              value={owner.buttons.some((b) => b.id === source.buttonId) ? source.buttonId : owner.buttons[0].id}
              options={owner.buttons.map((b) => ({ value: b.id, label: b.label || b.id }))}
              onChange={(buttonId) => set({ source: { kind: 'button', buttonId } })}
            />
          )}
        </Field>
      )}

      <Field label="Then">
        <Select value={action.kind} options={ACTIONS} onChange={changeAction} />
      </Field>
      {action.kind === 'runScript' && (
        <Field label="Script">
          {scripts.length === 0 ? (
            <span className="hg-hint">No scripts yet. Add one in the Data tab.</span>
          ) : (
            <Select
              value={scripts.some((s) => s.id === action.scriptEntryId) ? action.scriptEntryId : scripts[0].id}
              options={scripts.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(scriptEntryId) => set({ action: { kind: 'runScript', scriptEntryId } })}
            />
          )}
        </Field>
      )}
      {action.kind === 'emit' && (
        <>
          <Field label="Event">
            <TextInput value={action.event} list={listId} onCommit={(event) => event.trim() && set({ action: { ...action, event: event.trim() } })} />
          </Field>
          <Field label="To">
            <Select
              value={action.scope}
              options={[
                { value: 'global', label: 'Everything (global)' },
                { value: 'adjacent', label: 'Connected objects' },
                { value: 'self', label: 'Only this object' },
              ]}
              onChange={(scope) => set({ action: { ...action, scope } })}
            />
          </Field>
          <Field label="Payload">
            <TextInput
              monospace
              value={action.payload === undefined ? '' : formatLoose(action.payload as JsonValue)}
              placeholder={'optional: 42, true, "text", {…}'}
              onCommit={(text) => {
                const { payload: _dropped, ...rest } = action;
                set({ action: text.trim() === '' ? rest : { ...rest, payload: parseLoose(text) } });
              }}
            />
          </Field>
        </>
      )}
      {action.kind === 'playAnimation' && (
        <Field label="Animation">
          {animations.length === 0 ? (
            <span className="hg-hint">No animations yet. Add one under Appearance → Animations.</span>
          ) : (
            <Select
              value={animations.some((a) => a.id === action.animationId) ? action.animationId : animations[0].id}
              options={animations.map((a) => ({ value: a.id, label: a.name }))}
              onChange={(animationId) => set({ action: { kind: 'playAnimation', animationId } })}
            />
          )}
        </Field>
      )}
    </>
  );
}
