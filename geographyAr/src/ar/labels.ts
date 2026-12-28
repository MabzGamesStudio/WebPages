/** Keeps labels from piling on top of each other within one frame. */
export class LabelSpace {
  private boxes: [number, number, number, number][] = [];

  claim(x: number, y: number, w: number, h: number): boolean {
    for (const [bx, by, bw, bh] of this.boxes) {
      if (x < bx + bw && x + w > bx && y < by + bh && y + h > by) return false;
    }
    this.boxes.push([x, y, w, h]);
    return true;
  }
}

export function outlinedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}
