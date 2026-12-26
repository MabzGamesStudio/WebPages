import { useEffect, useState } from 'react';
import type { GraphObject, TriggerDataEntry } from '../../types';
import type { TriggerLogEntry } from '../../core/triggers/triggerEngine';
import { useConsoleStore } from '../../store/consoleStore';
import { triggerEngine } from '../../store/engines';
import { Button } from '../common/Button';
import { Section } from '../common/Section';
import { createDataEntry } from './data/createDataEntry';
import { runActionNow } from './data/runBinding';
import { TriggerBindingEditor } from './data/TriggerBindingEditor';
import type { InspectorTabProps } from './selectionTypes';
import { useEdit } from './useEdit';

const MAX_LOG = 40;

/** What a binding does, in a short sentence for the section title. */
function describe(entry: TriggerDataEntry): string {
  const { source, action } = entry.binding;
  const when = source.kind === 'click' ? 'click' : source.kind === 'viewEnter' ? 'view opens' : source.kind === 'button' ? 'button' : `${source.kind === 'global' ? '' : 'adjacent '}${source.event}`;
  const then = action.kind === 'runScript' ? 'run script' : action.kind === 'emit' ? `emit ${action.event}` : action.kind === 'playAnimation' ? 'play animation' : 'enter subgraph';
  return `${when} → ${then}`;
}

/** Recent events the trigger engine handled while this tab is open: what fired, and what it ran. */
function useTriggerLog(): TriggerLogEntry[] {
  const [entries, setEntries] = useState<TriggerLogEntry[]>([]);
  useEffect(() => triggerEngine.log.subscribe((entry) => setEntries((prev) => [entry, ...prev].slice(0, MAX_LOG))), []);
  return entries;
}

/**
 * Every trigger on the selection in one place: when something happens (click, view opens, a
 * button, a global or neighbouring event) do something (run a script, emit an event, play an
 * animation, go into the subgraph). "Fire now" tests the action without waiting for the cause.
 * Below: what scripts printed and what the engine handled.
 */
export function TriggersTab({ selection }: InspectorTabProps) {
  const edit = useEdit(selection);
  const log = useTriggerLog();
  const consoleEntries = useConsoleStore((s) => s.entries);
  const clearConsole = useConsoleStore((s) => s.clear);
  const objects: GraphObject[] = [...selection.nodes, ...selection.edges];

  const change = (entry: TriggerDataEntry, binding: TriggerDataEntry['binding']): void =>
    edit.each('Edit trigger', (object) => {
      const target = object.data.find((e) => e.id === entry.id);
      if (target?.kind === 'trigger') target.binding = binding;
    });

  const remove = (entry: TriggerDataEntry): void =>
    edit.each('Delete trigger', (object) => {
      object.data = object.data.filter((e) => e.id !== entry.id);
    });

  return (
    <div className="hg-triggers-tab">
      <div className="hg-row">
        <Button
          variant="primary"
          onClick={() => edit.each('Add trigger', (object) => void object.data.push(createDataEntry('trigger', object.data.map((e) => e.name))))}
        >
          {objects.length > 1 ? `Add trigger to all ${objects.length}` : 'Add trigger'}
        </Button>
      </div>

      {objects.map((object) => {
        const triggers = object.data.filter((e): e is TriggerDataEntry => e.kind === 'trigger');
        return (
          <div key={object.id} className="hg-triggers-tab__owner">
            {objects.length > 1 && <h4 className="hg-section-title">{object.name || object.id}</h4>}
            {triggers.length === 0 && <p className="hg-hint">No triggers.</p>}
            {triggers.map((entry) => (
              <Section
                key={entry.id}
                title={`${entry.name}: ${describe(entry)}`}
                action={
                  <span className="hg-row hg-row--tight">
                    <Button title="Run the action now" onClick={() => runActionNow(object, entry.id, entry.binding.action, `Fire "${entry.name}"`)}>Fire now</Button>
                    <Button variant="danger" title="Delete trigger" onClick={() => remove(entry)}>×</Button>
                  </span>
                }
              >
                <TriggerBindingEditor owner={object} binding={entry.binding} onChange={(binding) => change(entry, binding)} />
              </Section>
            ))}
          </div>
        );
      })}

      <Section
        title="Console"
        defaultOpen
        action={<Button variant="ghost" onClick={clearConsole} disabled={consoleEntries.length === 0}>Clear</Button>}
      >
        {consoleEntries.length === 0 && <p className="hg-hint">Output of <code>api.log(…)</code> and script errors appear here.</p>}
        <ul className="hg-console">
          {[...consoleEntries].reverse().map((entry) => (
            <li key={entry.id} className={`hg-console__line hg-console__line--${entry.level}`}>{entry.text}</li>
          ))}
        </ul>
      </Section>

      <Section title="Recent events" defaultOpen={false}>
        {log.length === 0 && <p className="hg-hint">Events handled while this tab is open are listed here.</p>}
        <ul className="hg-console">
          {log.map((entry, i) => (
            <li key={`${entry.timestamp}-${i}`} className={`hg-console__line${entry.error ? ' hg-console__line--error' : ''}`}>
              <strong>{entry.event.name}</strong> from {entry.event.origin.objectId ?? entry.event.origin.kind} · {entry.fired.length} binding{entry.fired.length === 1 ? '' : 's'}
              {entry.error ? ` · ${entry.error}` : ''}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
