import type { LabelSpec, Size2, Vec2 } from '../../types';

/** Space kept between a label and the edge of its shape when it is aligned to that edge. */
const BOX_PADDING = 4;
/** A label longer than this is cut: nobody can read it, and measuring it every frame would be slow. */
const MAX_CHARACTERS = 2000;
const MAX_LINES = 100;

export function fontString(style: LabelSpec['style']): string {
  const weight = style.fontWeight === 'normal' ? 'normal' : style.fontWeight === 'bold' ? 'bold' : String(style.fontWeight);
  return `${style.italic ? 'italic ' : ''}${weight} ${Math.max(1, style.fontSize)}px ${style.fontFamily}`;
}

/** Splits `text` into lines at its line breaks and, when `maxWidth` is set, at spaces so no line is wider (a single long word stays whole). */
export function layoutLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number | null): string[] {
  const source = text.length > MAX_CHARACTERS ? `${text.slice(0, MAX_CHARACTERS)}…` : text;
  const lines: string[] = [];
  for (const paragraph of source.split(/\r?\n/)) {
    if (maxWidth === null || !(maxWidth > 0)) {
      lines.push(paragraph);
    } else {
      let current = '';
      for (const word of paragraph.split(' ')) {
        const candidate = current === '' ? word : `${current} ${word}`;
        if (current !== '' && ctx.measureText(candidate).width > maxWidth) {
          lines.push(current);
          current = word;
        } else {
          current = candidate;
        }
      }
      lines.push(current);
    }
    if (lines.length >= MAX_LINES) break;
  }
  return lines.slice(0, MAX_LINES);
}

/**
 * Draws already-expanded label text (see core/appearance/template.ts) around `center`, using the
 * label's font, colour, alignment, wrapping and offset. When zoomScaling.text is false the caller
 * pre-applies an inverse-zoom transform so the text keeps a constant screen size.
 *
 * Alignment works like the CSS box it is named after. Without `box` the text block is placed
 * around `center` (left = starts there, center = centred on it, right = ends there). With `box`
 * (the size of the shape the label belongs to) left / right / top / bottom line the text up with
 * that edge of the shape, a little inside it.
 */
export function drawLabel(ctx: CanvasRenderingContext2D, label: LabelSpec, text: string, center: Vec2, box?: Size2): void {
  if (!label.visible || text.length === 0) return;
  const style = label.style;
  const fontSize = Math.max(1, style.fontSize);

  ctx.save();
  ctx.font = fontString(style);
  ctx.fillStyle = style.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const lines = layoutLines(ctx, text, style.maxWidth);
  const lineHeight = fontSize * Math.max(0.5, style.lineHeight);
  const blockHeight = lines.length * lineHeight;
  const widest = style.maxWidth !== null && style.maxWidth > 0 ? style.maxWidth : Math.max(...lines.map((line) => ctx.measureText(line).width));

  const left = box ? center.x - box.w / 2 + BOX_PADDING : center.x;
  const right = box ? center.x + box.w / 2 - BOX_PADDING : center.x;
  const top = box ? center.y - box.h / 2 + BOX_PADDING : center.y;
  const bottom = box ? center.y + box.h / 2 - BOX_PADDING : center.y;

  const blockLeft = (style.align === 'left' ? left : style.align === 'right' ? right - widest : center.x - widest / 2) + style.offset.x;
  const blockTop = (style.verticalAlign === 'top' ? top : style.verticalAlign === 'bottom' ? bottom - blockHeight : center.y - blockHeight / 2) + style.offset.y;

  lines.forEach((line, index) => {
    const x = style.align === 'left' ? blockLeft : style.align === 'right' ? blockLeft + widest : blockLeft + widest / 2;
    ctx.textAlign = style.align;
    ctx.fillText(line, x, blockTop + (index + 0.5) * lineHeight);
  });
  ctx.restore();
}
