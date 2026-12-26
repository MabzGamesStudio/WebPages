import type { DeepPartial, NodeShape, ShapeAppearance } from '../../../types';
import { Field } from '../../common/Field';
import { NumberInput } from '../../common/NumberInput';
import { PairInput } from '../../common/PairInput';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import { Checkbox } from '../../common/Checkbox';
import { Section } from '../../common/Section';
import { DashEditor } from './DashEditor';
import { ImageEditor } from './ImageEditor';
import { PaintEditor } from './PaintEditor';
import { ShadowEditor } from './ShadowEditor';
import { TextStyleEditor } from './TextStyleEditor';

interface ShapeAppearanceEditorProps {
  value: ShapeAppearance;
  onChange(patch: DeepPartial<ShapeAppearance>, mergeKey?: string): void;
  /** Where the shape sits: "node" bodies have a position of their own, an edge badge hangs on the line. */
  noun?: string;
}

const SHAPES: Array<{ value: NodeShape; label: string }> = [
  { value: 'circle', label: 'Circle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'rect', label: 'Rectangle' },
  { value: 'roundRect', label: 'Rounded rectangle' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'hexagon', label: 'Hexagon' },
  { value: 'star', label: 'Star' },
  { value: 'polygon', label: 'Polygon' },
  { value: 'none', label: 'None (only text / image)' },
];

/**
 * Shared by node bodies and edge badges: shape + shape params, size, offset, PaintEditor for
 * fill, stroke (paint/width/dash), shadow, image background (picker + fit + opacity),
 * label template + TextStyleEditor, opacity.
 */
export function ShapeAppearanceEditor({ value, onChange }: ShapeAppearanceEditorProps) {
  return (
    <>
      <Section title="Shape">
        <Field label="Shape">
          <Select value={value.shape} options={SHAPES} onChange={(shape) => onChange({ shape }, 'shape')} />
        </Field>
        {value.shape === 'roundRect' && (
          <Field label="Corner radius">
            <NumberInput value={value.shapeParams.cornerRadius ?? 8} min={0} onChange={(cornerRadius) => onChange({ shapeParams: { cornerRadius } }, 'shape.params')} />
          </Field>
        )}
        {value.shape === 'polygon' && (
          <Field label="Sides">
            <NumberInput value={value.shapeParams.sides ?? 5} min={3} max={24} onChange={(sides) => onChange({ shapeParams: { sides: Math.round(sides) } }, 'shape.params')} />
          </Field>
        )}
        {value.shape === 'star' && (
          <Field label="Inner radius">
            <NumberInput value={value.shapeParams.innerRadiusRatio ?? 0.5} min={0.1} max={0.95} step={0.05} onChange={(innerRadiusRatio) => onChange({ shapeParams: { innerRadiusRatio } }, 'shape.params')} />
          </Field>
        )}
        <Field label="Size">
          <PairInput a={value.size.w} b={value.size.h} labels={['w', 'h']} min={1} onChange={(w, h) => onChange({ size: { w, h } }, 'size')} />
        </Field>
        <Field label="Offset">
          <PairInput a={value.offset.x} b={value.offset.y} labels={['x', 'y']} onChange={(x, y) => onChange({ offset: { x, y } }, 'offset')} />
        </Field>
        <Field label="Opacity">
          <NumberInput value={value.opacity} min={0} max={1} step={0.1} onChange={(opacity) => onChange({ opacity }, 'opacity')} />
        </Field>
      </Section>

      <Section title="Fill">
        <PaintEditor value={value.fill} onChange={(fill) => fill.kind !== 'alongPath' && onChange({ fill }, 'fill')} />
      </Section>

      <Section title="Outline" defaultOpen={false}>
        <Field label="Color">
          <PaintEditor value={value.stroke.paint} onChange={(paint) => paint.kind !== 'alongPath' && onChange({ stroke: { paint } }, 'stroke.paint')} />
        </Field>
        <Field label="Width">
          <NumberInput value={value.stroke.width} min={0} step={0.5} onChange={(width) => onChange({ stroke: { width } }, 'stroke.width')} />
        </Field>
        <Field label="Dash">
          <DashEditor value={value.stroke.dash} onChange={(dash) => onChange({ stroke: { dash } }, 'stroke.dash')} />
        </Field>
      </Section>

      <Section title="Shadow" defaultOpen={false}>
        <ShadowEditor value={value.shadow} onChange={(shadow) => onChange({ shadow }, 'shadow')} />
      </Section>

      <Section title="Image" defaultOpen={false}>
        <ImageEditor value={value.image} onChange={(image) => onChange({ image }, 'image')} />
      </Section>

      <Section title="Text" defaultOpen={false}>
        <Field label="Visible">
          <Checkbox checked={value.label.visible} onChange={(visible) => onChange({ label: { visible } }, 'label.visible')} />
        </Field>
        <Field label="Text">
          <TextInput multiline value={value.label.template} placeholder="{{name}}" onCommit={(template) => onChange({ label: { template } }, 'label.template')} />
        </Field>
        <p className="hg-hint">
          Placeholders: <code>{'{{name}}'}</code> <code>{'{{id}}'}</code> <code>{'{{tags}}'}</code> <code>{'{{data.entry.key}}'}</code>
        </p>
        <TextStyleEditor value={value.label.style} onChange={(style) => onChange({ label: { style } }, 'label.style')} />
      </Section>
    </>
  );
}
