import type { AnimatableProperty, AnimationDef, AnimationTrack, EasingName, EdgeAppearance, Keyframe, LinePaint, NodeAppearance, Paint } from '../../../types';
import { animationEngine, engineClockMs } from '../../../store/engines';
import { requestRender } from '../../../store/renderRequest';
import { getByPath } from '../../../utils/deepMerge';
import { newId } from '../../../utils/id';
import { Button } from '../../common/Button';
import { ColorInput } from '../../common/ColorInput';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { PairInput } from '../../common/PairInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import type { Edit } from '../useEdit';
import { PaintEditor } from './PaintEditor';

interface AnimationEditorProps {
  kind: 'node' | 'edge';
  appearance: NodeAppearance | EdgeAppearance;
  edit: Edit;
}

type ValueKind = 'number' | 'size' | 'offset' | 'paint' | 'linePaint' | 'color' | 'text';

interface PropertyInfo {
  label: string;
  value: ValueKind;
  /** Where the current value is read from, when it differs from the property path (edges redirect a few). */
  read?: string;
}

const NODE_PROPERTIES: Partial<Record<AnimatableProperty, PropertyInfo>> = {
  opacity: { label: 'Opacity', value: 'number' },
  size: { label: 'Size', value: 'size' },
  offset: { label: 'Offset', value: 'offset' },
  fill: { label: 'Fill color', value: 'paint' },
  'stroke.paint': { label: 'Outline color', value: 'paint' },
  'stroke.width': { label: 'Outline width', value: 'number' },
  'shadow.color': { label: 'Shadow color', value: 'color' },
  'shadow.blur': { label: 'Shadow blur', value: 'number' },
  'image.src': { label: 'Image', value: 'text' },
  'image.opacity': { label: 'Image opacity', value: 'number' },
  'label.template': { label: 'Text', value: 'text' },
  'label.style.color': { label: 'Text color', value: 'color' },
  'label.style.fontSize': { label: 'Text size', value: 'number' },
};

const EDGE_PROPERTIES: Partial<Record<AnimatableProperty, PropertyInfo>> = {
  opacity: { label: 'Opacity', value: 'number', read: 'line.opacity' },
  'line.paint': { label: 'Line color', value: 'linePaint' },
  'line.width': { label: 'Line width', value: 'number' },
  'line.dashOffset': { label: 'Dash offset (marching ants)', value: 'number' },
  'tailHead.size': { label: 'Start arrow size', value: 'number' },
  'headHead.size': { label: 'End arrow size', value: 'number' },
  'shadow.color': { label: 'Shadow color', value: 'color', read: 'line.shadow.color' },
  'shadow.blur': { label: 'Shadow blur', value: 'number', read: 'line.shadow.blur' },
  'badge.fill': { label: 'Badge color', value: 'paint' },
  'badge.size': { label: 'Badge size', value: 'size' },
  'badge.label.template': { label: 'Badge text', value: 'text' },
  'badge.image.src': { label: 'Badge image', value: 'text' },
};

const EASINGS: Array<{ value: EasingName; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'easeInOut', label: 'Ease in-out' },
  { value: 'step', label: 'Hold (jump)' },
  { value: 'bounce', label: 'Bounce' },
];

const clone = <T,>(value: T): T => structuredClone(value);

/** Value for a new keyframe: what the property is now, so the animation starts from the current look. */
function currentValue(info: PropertyInfo, property: string, appearance: NodeAppearance | EdgeAppearance): unknown {
  const value = getByPath(appearance, info.read ?? property);
  if (value !== undefined) return clone(value);
  return { number: 0, size: { w: 40, h: 40 }, offset: { x: 0, y: 0 }, paint: { kind: 'solid', color: '#3b6fd4' }, linePaint: { kind: 'solid', color: '#3b6fd4' }, color: '#3b6fd4', text: '' }[info.value];
}

function ValueEditor({ type, value, onChange }: { type: ValueKind; value: unknown; onChange(value: unknown): void }) {
  if (type === 'number') return <NumberInput value={typeof value === 'number' ? value : 0} onChange={onChange} />;
  if (type === 'color') return <ColorInput value={typeof value === 'string' ? value : '#000000'} onChange={onChange} />;
  if (type === 'text') return <TextInput value={typeof value === 'string' ? value : ''} onCommit={onChange} />;
  if (type === 'size') {
    const size = (value ?? { w: 40, h: 40 }) as { w: number; h: number };
    return <PairInput a={size.w} b={size.h} labels={['w', 'h']} min={1} onChange={(w, h) => onChange({ w, h })} />;
  }
  if (type === 'offset') {
    const offset = (value ?? { x: 0, y: 0 }) as { x: number; y: number };
    return <PairInput a={offset.x} b={offset.y} labels={['x', 'y']} onChange={(x, y) => onChange({ x, y })} />;
  }
  return <PaintEditor value={(value ?? { kind: 'solid', color: '#3b6fd4' }) as Paint | LinePaint} allowAlongPath={type === 'linePaint'} onChange={onChange} />;
}

/**
 * Animations on the selected object (stored in appearance.animations): name, timing, how often
 * and when it starts, and tracks. A track animates one property between keyframes (time 0 to 1
 * within one run). "Play" previews it on the canvas, in edit mode too.
 */
export function AnimationEditor({ kind, appearance, edit }: AnimationEditorProps) {
  const properties = kind === 'node' ? NODE_PROPERTIES : EDGE_PROPERTIES;
  const animations = appearance.animations;
  const single = edit.refs.length === 1;

  /** Replaces the whole list (arrays are stored whole): the object keeps its own copy of it. */
  const save = (label: string, next: AnimationDef[], mergeKey?: string): void =>
    edit.appearance(label, kind === 'node' ? { node: { animations: next } } : { edge: { animations: next } }, mergeKey);
  const change = (index: number, patch: Partial<AnimationDef>, mergeKey?: string): void =>
    save('Edit animation', animations.map((a, i) => (i === index ? { ...clone(a), ...patch } : clone(a))), mergeKey ? `anim.${index}.${mergeKey}` : undefined);
  const changeTrack = (index: number, trackIndex: number, track: AnimationTrack, mergeKey?: string): void =>
    change(index, { tracks: animations[index].tracks.map((t, i) => (i === trackIndex ? track : t)) }, mergeKey);

  const add = (): void =>
    save('Add animation', [
      ...animations.map(clone),
      { id: newId('anim-'), name: `Animation ${animations.length + 1}`, durationMs: 1000, delayMs: 0, loop: 'once', iterations: 1, start: { kind: 'manual' }, tracks: [] },
    ]);

  const play = (animation: AnimationDef): void => {
    for (const ref of edit.refs) animationEngine.play(ref.id, animation.id, engineClockMs());
    requestRender();
  };

  return (
    <div className="hg-animation-editor">
      {animations.length === 0 && <p className="hg-hint">No animations. They change a look over time: color, size, text, image…</p>}
      {animations.map((animation, index) => (
        <div className="hg-animation" key={animation.id}>
          <div className="hg-animation__head">
            <TextInput value={animation.name} onCommit={(name) => change(index, { name })} />
            {single && <Button title="Preview on the canvas" onClick={() => play(animation)}>Play</Button>}
            <Button variant="danger" title="Delete animation" onClick={() => save('Delete animation', animations.filter((_, i) => i !== index).map(clone))}>×</Button>
          </div>
          <Field label="Duration">
            <NumberInput value={animation.durationMs} min={1} unit="ms" onChange={(durationMs) => change(index, { durationMs }, 'duration')} />
          </Field>
          <Field label="Delay">
            <NumberInput value={animation.delayMs} min={0} unit="ms" onChange={(delayMs) => change(index, { delayMs }, 'delay')} />
          </Field>
          <Field label="Repeat">
            <span className="hg-row">
              <Select
                value={animation.loop}
                options={[
                  { value: 'once', label: 'Once' },
                  { value: 'loop', label: 'Loop' },
                  { value: 'pingPong', label: 'Back and forth' },
                ]}
                onChange={(loop) => change(index, { loop })}
              />
              {animation.loop !== 'once' && (
                <Select
                  value={animation.iterations === 'infinite' ? 'infinite' : 'count'}
                  options={[
                    { value: 'infinite', label: 'Forever' },
                    { value: 'count', label: 'Times' },
                  ]}
                  onChange={(next) => change(index, { iterations: next === 'infinite' ? 'infinite' : 2 })}
                />
              )}
              {animation.loop !== 'once' && animation.iterations !== 'infinite' && (
                <NumberInput value={animation.iterations} min={1} onChange={(n) => change(index, { iterations: Math.max(1, Math.round(n)) }, 'iterations')} />
              )}
            </span>
          </Field>
          <Field label="Starts">
            <span className="hg-stack">
              <Select
                value={animation.start.kind}
                options={[
                  { value: 'manual', label: 'By hand (play / script)' },
                  { value: 'onViewEnter', label: 'When the view opens' },
                  { value: 'onTrigger', label: 'On a trigger event' },
                ]}
                onChange={(next) => change(index, { start: next === 'onTrigger' ? { kind: 'onTrigger', event: 'click' } : { kind: next } })}
              />
              {animation.start.kind === 'onTrigger' && (
                <TextInput value={animation.start.event} placeholder="event name" onCommit={(event) => event.trim() && change(index, { start: { kind: 'onTrigger', event: event.trim() } })} />
              )}
            </span>
          </Field>

          {animation.tracks.map((track, trackIndex) => {
            const info = properties[track.property];
            const type = info?.value ?? 'text';
            const keyframeChange = (k: number, patch: Partial<Keyframe>, key?: string): void =>
              changeTrack(index, trackIndex, { ...track, keyframes: track.keyframes.map((frame, i) => (i === k ? { ...clone(frame), ...patch } : clone(frame))) }, key ? `${track.id}.${k}.${key}` : undefined);
            return (
              <div className="hg-track" key={track.id}>
                <div className="hg-track__head">
                  <span className="hg-track__title">{info?.label ?? track.property}</span>
                  <Button variant="danger" title="Delete track" onClick={() => change(index, { tracks: animation.tracks.filter((_, i) => i !== trackIndex) })}>×</Button>
                </div>
                {track.keyframes.map((frame, k) => (
                  <div className="hg-keyframe" key={k}>
                    <div className="hg-keyframe__head">
                      <span className="hg-pair__label">at</span>
                      <NumberInput value={frame.time} min={0} max={1} step={0.05} onChange={(time) => keyframeChange(k, { time }, 'time')} />
                      <Select value={frame.easing} options={EASINGS} onChange={(easing) => keyframeChange(k, { easing })} />
                      <Button
                        variant="ghost"
                        title="Delete keyframe"
                        disabled={track.keyframes.length <= 1}
                        onClick={() => changeTrack(index, trackIndex, { ...track, keyframes: track.keyframes.filter((_, i) => i !== k) })}
                      >
                        ×
                      </Button>
                    </div>
                    <ValueEditor type={type} value={frame.value} onChange={(value) => keyframeChange(k, { value }, 'value')} />
                  </div>
                ))}
                <Button
                  onClick={() => {
                    const last = track.keyframes.at(-1);
                    const frame: Keyframe = { time: Math.min(1, (last?.time ?? 0) + 0.5), value: clone(last?.value ?? currentValue(info ?? { label: '', value: type }, track.property, appearance)), easing: 'linear' };
                    changeTrack(index, trackIndex, { ...track, keyframes: [...track.keyframes, frame].sort((a, b) => a.time - b.time) });
                  }}
                >
                  + Keyframe
                </Button>
              </div>
            );
          })}
          <Field label="Add track">
            <Select
              value={'' as AnimatableProperty}
              options={[{ value: '' as AnimatableProperty, label: 'Choose a property…' }, ...Object.entries(properties).map(([value, info]) => ({ value: value as AnimatableProperty, label: info.label }))]}
              onChange={(property) => {
                const info = properties[property];
                if (!info) return;
                const start = currentValue(info, property, appearance);
                change(index, {
                  tracks: [
                    ...animation.tracks.map(clone),
                    { id: newId('track-'), property, keyframes: [{ time: 0, value: start, easing: 'linear' }, { time: 1, value: clone(start), easing: 'linear' }] },
                  ],
                });
              }}
            />
          </Field>
        </div>
      ))}
      <Button onClick={add}>+ Add animation</Button>
    </div>
  );
}
