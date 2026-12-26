import type { ButtonConfig, NodeShape } from '../../types';
import { newId } from '../../utils/id';
import { Button } from '../common/Button';
import { ColorInput } from '../common/ColorInput';
import { Field } from '../common/Field';
import { PairInput } from '../common/PairInput';
import { Section } from '../common/Section';
import { Select } from '../common/Select';
import { TextInput } from '../common/TextInput';
import { NumberInput } from '../common/NumberInput';
import { PaintEditor } from './appearance/PaintEditor';
import type { InspectorTabProps } from './selectionTypes';
import { useEdit } from './useEdit';

const SHAPES: Array<{ value: NodeShape; label: string }> = [
  { value: 'roundRect', label: 'Rounded rectangle' },
  { value: 'rect', label: 'Rectangle' },
  { value: 'circle', label: 'Circle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'hexagon', label: 'Hexagon' },
];

const VISIBLE_IN: Array<{ value: ButtonConfig['visibleIn']; label: string }> = [
  { value: 'view', label: 'View mode only' },
  { value: 'edit', label: 'Edit mode only' },
  { value: 'both', label: 'Both modes' },
];

function newButton(existing: ButtonConfig[]): ButtonConfig {
  return {
    id: newId('btn-'),
    label: `Button ${existing.length + 1}`,
    shape: 'roundRect',
    size: { w: 72, h: 26 },
    offset: { x: 0, y: -(existing.length * 32 + 56) },
    fill: { kind: 'solid', color: '#3b6fd4' },
    textStyle: {
      fontFamily: 'system-ui, sans-serif',
      fontSize: 12,
      fontWeight: 'normal',
      italic: false,
      color: '#ffffff',
      align: 'center',
      verticalAlign: 'middle',
      lineHeight: 1.2,
      maxWidth: null,
      offset: { x: 0, y: 0 },
    },
    visibleIn: 'view',
  };
}

/**
 * Buttons attached to the selection: a small clickable control drawn next to the object. Clicking
 * one raises the "button" trigger source, which a trigger entry (Triggers tab) can respond to.
 * With several objects selected, "Add" gives each of them the button and the list shows the first
 * object's buttons; a change applies by matching button id, so it reaches the objects that share it.
 */
export function ButtonConfigEditor({ selection }: InspectorTabProps) {
  const edit = useEdit(selection);
  const objects = [...selection.nodes, ...selection.edges];
  const first = objects[0];
  if (!first) return null;
  const buttons = first.buttons;

  const change = (id: string, patch: Partial<ButtonConfig>, mergeKey?: string): void =>
    edit.each('Edit button', (object) => {
      const target = object.buttons.find((b) => b.id === id);
      if (target) Object.assign(target, patch);
    }, mergeKey ? `button:${id}:${mergeKey}` : undefined);

  return (
    <Section title="Buttons" defaultOpen={buttons.length > 0}>
      {buttons.length === 0 && <p className="hg-hint">Buttons are clickable controls next to an object. Clicking one starts a trigger.</p>}
      {buttons.map((button) => (
        <Section
          key={button.id}
          title={button.label || 'Button'}
          defaultOpen={buttons.length <= 2}
          action={
            <Button variant="danger" title="Delete button" onClick={() => edit.each('Delete button', (object) => void (object.buttons = object.buttons.filter((b) => b.id !== button.id)))}>
              ×
            </Button>
          }
        >
          <Field label="Label">
            <TextInput value={button.label} onCommit={(label) => change(button.id, { label })} />
          </Field>
          <Field label="Shape">
            <Select value={button.shape} options={SHAPES} onChange={(shape) => change(button.id, { shape })} />
          </Field>
          <Field label="Size">
            <PairInput a={button.size.w} b={button.size.h} labels={['w', 'h']} min={4} onChange={(w, h) => change(button.id, { size: { w, h } }, 'size')} />
          </Field>
          <Field label="Offset">
            <PairInput a={button.offset.x} b={button.offset.y} labels={['x', 'y']} onChange={(x, y) => change(button.id, { offset: { x, y } }, 'offset')} />
          </Field>
          <Field label="Color">
            <PaintEditor value={button.fill} allowNone={false} onChange={(fill) => fill.kind !== 'alongPath' && change(button.id, { fill }, 'fill')} />
          </Field>
          <Field label="Text color">
            <ColorInput value={button.textStyle.color} onChange={(color) => change(button.id, { textStyle: { ...button.textStyle, color } }, 'textColor')} />
          </Field>
          <Field label="Text size">
            <NumberInput value={button.textStyle.fontSize} min={4} onChange={(fontSize) => change(button.id, { textStyle: { ...button.textStyle, fontSize } }, 'fontSize')} />
          </Field>
          <Field label="Shown in">
            <Select value={button.visibleIn} options={VISIBLE_IN} onChange={(visibleIn) => change(button.id, { visibleIn })} />
          </Field>
          <p className="hg-hint">Its id <code>{button.id}</code> is what a trigger with “one of its buttons is clicked” listens to.</p>
        </Section>
      ))}
      <Button onClick={() => edit.each('Add button', (object) => void object.buttons.push(newButton(object.buttons)))}>
        {objects.length > 1 ? `+ Add button to all ${objects.length}` : '+ Add button'}
      </Button>
    </Section>
  );
}
