import type { DeepPartial, GlobalButtonConfig, GlobalTriggerDef, ProjectSettings } from '../../types';
import { createUserEvent } from '../../core/triggers/triggerEvents';
import { mergeInto } from '../../utils/deepMerge';
import { newId } from '../../utils/id';
import { dispatchTrigger } from '../../store/engines';
import { mutateActive } from '../../store/mutator';
import { currentViewIdNow } from '../../store/navigationController';
import { useActiveProject } from '../../store/selectors';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { ColorInput } from '../common/ColorInput';
import { Field } from '../common/Field';
import { NumberInput } from '../common/NumberInput';
import { PairInput } from '../common/PairInput';
import { Section } from '../common/Section';
import { Select } from '../common/Select';
import { TextInput } from '../common/TextInput';
import { ArrowHeadEditor } from '../rightPanel/appearance/ArrowHeadEditor';
import { LineStyleEditor } from '../rightPanel/appearance/LineStyleEditor';
import { ShapeAppearanceEditor } from '../rightPanel/appearance/ShapeAppearanceEditor';
import { ZoomScalingEditor } from '../rightPanel/appearance/ZoomScalingEditor';

const CORNERS: Array<{ value: GlobalButtonConfig['corner']; label: string }> = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
];

/**
 * Project-wide settings: the plane (grid, colors, zoom limits), the look every node and edge starts
 * from (individual objects and tag styles override it), switches for animations and scripts, global
 * events and the buttons that raise them in view mode. Every change is one undoable step.
 */
export function GlobalOptionsTab() {
  const settings = useActiveProject().settings;

  const patch = (label: string, change: DeepPartial<ProjectSettings>, mergeKey?: string): void =>
    mutateActive(label, (draft) => mergeInto(draft.settings as unknown as Record<string, unknown>, change as Record<string, unknown>), {
      source: 'user',
      mergeKey: mergeKey ? `settings:${mergeKey}` : undefined,
    });

  const setTriggers = (globalTriggers: GlobalTriggerDef[]): void => patch('Change global events', { globalTriggers });
  const setButtons = (globalButtons: GlobalButtonConfig[]): void => patch('Change global buttons', { globalButtons });
  const editTrigger = (id: string, change: Partial<GlobalTriggerDef>): void => setTriggers(settings.globalTriggers.map((t) => (t.id === id ? { ...t, ...change } : t)));
  const editButton = (id: string, change: Partial<GlobalButtonConfig>): void => setButtons(settings.globalButtons.map((b) => (b.id === id ? { ...b, ...change } : b)));

  const node = settings.defaultNodeAppearance;
  const edge = settings.defaultEdgeAppearance;

  return (
    <div className="hg-global-options">
      <Section title="Plane">
        <Field label="Grid size">
          <NumberInput value={settings.gridSize} min={2} unit="px" onChange={(gridSize) => patch('Change grid size', { gridSize }, 'gridSize')} />
        </Field>
        <Field label="Background">
          <ColorInput value={settings.backgroundColor} noAlpha onChange={(backgroundColor) => patch('Change background', { backgroundColor }, 'background')} />
        </Field>
        <Field label="Grid color">
          <ColorInput value={settings.gridColor} onChange={(gridColor) => patch('Change grid color', { gridColor }, 'gridColor')} />
        </Field>
        <Field label="Zoom range">
          <PairInput
            a={settings.zoomLimits.min}
            b={settings.zoomLimits.max}
            labels={['min', 'max']}
            min={0.01}
            step={0.05}
            onChange={(min, max) => min < max && patch('Change zoom limits', { zoomLimits: { min, max } })}
          />
        </Field>
      </Section>

      <Section title="Size limits">
        <Field label="Max nodes">
          <NumberInput value={settings.maxNodes} min={100} max={1000000} step={1000} onChange={(n) => patch('Change max nodes', { maxNodes: Math.round(n) })} />
        </Field>
        <Field label="Dependency depth">
          <NumberInput value={settings.dependencyDepth} min={1} max={50} onChange={(n) => patch('Change dependency depth', { dependencyDepth: Math.round(n) })} />
        </Field>
        <p className="hg-hint">Max nodes counts every view together. Dependency depth is where the “Deep” button on code nodes starts.</p>
      </Section>

      <Section title="Behavior">
        <Field label="Animations">
          <Checkbox checked={settings.animationsEnabled} onChange={(animationsEnabled) => patch('Toggle animations', { animationsEnabled })} label="Play animations" />
        </Field>
        <Field label="Scripts">
          <Checkbox checked={settings.scriptingEnabled} onChange={(scriptingEnabled) => patch('Toggle scripting', { scriptingEnabled })} label="Run scripts" />
        </Field>
        <Field label="Event chain limit">
          <NumberInput value={settings.maxTriggerDepth} min={0} max={200} onChange={(n) => patch('Change trigger depth', { maxTriggerDepth: Math.round(n) })} />
        </Field>
        <p className="hg-hint">How many times events may trigger events. 0 runs only the first event; this stops infinite loops.</p>
      </Section>

      <Section title="Default node look" defaultOpen={false}>
        <p className="hg-hint">What every node looks like unless it, or one of its tags, says otherwise.</p>
        <ShapeAppearanceEditor value={node} onChange={(change, key) => patch('Change default node look', { defaultNodeAppearance: change }, `node.${key ?? ''}`)} />
        <Section title="Zoom scaling" defaultOpen={false}>
          <ZoomScalingEditor value={node.zoomScaling} onChange={(zoomScaling) => patch('Change default node zoom scaling', { defaultNodeAppearance: { zoomScaling } })} />
        </Section>
      </Section>

      <Section title="Default edge look" defaultOpen={false}>
        <Section title="Line">
          <LineStyleEditor value={edge.line} onChange={(line, key) => patch('Change default edge line', { defaultEdgeAppearance: { line } }, `edge.${key}`)} />
        </Section>
        <Section title="Start arrow" defaultOpen={false}>
          <ArrowHeadEditor side="tail" value={edge.tailHead} onChange={(tailHead) => patch('Change default start arrow', { defaultEdgeAppearance: { tailHead } })} />
        </Section>
        <Section title="End arrow" defaultOpen={false}>
          <ArrowHeadEditor side="head" value={edge.headHead} onChange={(headHead) => patch('Change default end arrow', { defaultEdgeAppearance: { headHead } })} />
        </Section>
        <Section title="Badge" defaultOpen={false}>
          <ShapeAppearanceEditor value={edge.badge} onChange={(badge, key) => patch('Change default edge badge', { defaultEdgeAppearance: { badge } }, `edgeBadge.${key ?? ''}`)} />
        </Section>
        <Field label="Click padding">
          <NumberInput value={edge.hitPadding} min={0} unit="px" onChange={(hitPadding) => patch('Change click padding', { defaultEdgeAppearance: { hitPadding } }, 'hitPadding')} />
        </Field>
      </Section>

      <Section title="Global events" defaultOpen={false}>
        <p className="hg-hint">Named events any trigger can listen for ("A global event happens"). "Fire" raises one now.</p>
        {settings.globalTriggers.map((trigger) => (
          <div className="hg-global-row" key={trigger.id}>
            <TextInput value={trigger.label} placeholder="label" onCommit={(label) => editTrigger(trigger.id, { label })} />
            <TextInput value={trigger.event} monospace placeholder="event name" onCommit={(event) => event.trim() && editTrigger(trigger.id, { event: event.trim() })} />
            <Button title="Raise this event now" onClick={() => dispatchTrigger(createUserEvent(trigger.event, currentViewIdNow()))}>Fire</Button>
            <Button variant="danger" title="Delete" onClick={() => setTriggers(settings.globalTriggers.filter((t) => t.id !== trigger.id))}>×</Button>
          </div>
        ))}
        <Button onClick={() => setTriggers([...settings.globalTriggers, { id: newId('gt-'), event: `event${settings.globalTriggers.length + 1}`, label: `Event ${settings.globalTriggers.length + 1}` }])}>
          + Add event
        </Button>
      </Section>

      <Section title="View-mode buttons" defaultOpen={false}>
        <p className="hg-hint">Buttons laid over the canvas in view mode. Each raises a global event.</p>
        {settings.globalButtons.map((button) => (
          <div className="hg-global-row hg-global-row--button" key={button.id}>
            <TextInput value={button.label} placeholder="label" onCommit={(label) => editButton(button.id, { label })} />
            <TextInput value={button.event} monospace placeholder="event" onCommit={(event) => event.trim() && editButton(button.id, { event: event.trim() })} />
            <Select value={button.corner} options={CORNERS} onChange={(corner) => editButton(button.id, { corner })} />
            <Button variant="danger" title="Delete" onClick={() => setButtons(settings.globalButtons.filter((b) => b.id !== button.id))}>×</Button>
          </div>
        ))}
        <Button onClick={() => setButtons([...settings.globalButtons, { id: newId('gb-'), label: 'Button', event: settings.globalTriggers[0]?.event ?? 'event', corner: 'top-right' }])}>
          + Add button
        </Button>
      </Section>
    </div>
  );
}
