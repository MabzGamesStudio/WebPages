import { Vec, v, add, sub, mul, dist, rad, TAU } from '../geom/vec';
import { SubPath, Seg, line, arc, cubic, ellipseCubics } from '../geom/segment';

/** SVG endpoint arc → centre form (SVG 1.1 appendix F.6). */
function svgArc(p: Vec, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, q: Vec): Seg[] {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (dist(p, q) < 1e-9) return [];
  if (!rx || !ry) return [line(p, q)];
  const phi = rad(rotDeg), c = Math.cos(phi), s = Math.sin(phi);
  const dx = (p.x - q.x) / 2, dy = (p.y - q.y) / 2;
  const x = c * dx + s * dy, y = -s * dx + c * dy;
  const lambda = (x * x) / (rx * rx) + (y * y) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const num = rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x;
  let k = Math.sqrt(Math.max(0, num / (rx * rx * y * y + ry * ry * x * x)));
  if (large === sweep) k = -k;
  const cx1 = (k * rx * y) / ry, cy1 = (-k * ry * x) / rx;
  const center = v(c * cx1 - s * cy1 + (p.x + q.x) / 2, s * cx1 + c * cy1 + (p.y + q.y) / 2);
  const a0 = Math.atan2((y - cy1) / ry, (x - cx1) / rx);
  let da = Math.atan2((-y - cy1) / ry, (-x - cx1) / rx) - a0;
  if (sweep && da < 0) da += TAU;
  if (!sweep && da > 0) da -= TAU;
  return Math.abs(rx - ry) < 1e-7 ? [arc(center, rx, a0 + phi, da)] : ellipseCubics(center, rx, ry, phi, a0, da);
}

export function parsePath(d: string): SubPath[] {
  const paths: SubPath[] = [];
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const num = () => {
    skip();
    const m = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(d.slice(i));
    if (!m) throw new Error('Bad path data');
    i += m[0].length;
    return Number(m[0]);
  };
  // Arc flags may be written without separators ("011 5 5").
  const flag = () => { skip(); const ch = d[i++]; if (ch !== '0' && ch !== '1') throw new Error('Bad arc flag'); return ch === '1'; };
  let cmd = '', cur = v(0, 0), start = v(0, 0), prevC: Vec | null = null, prevQ: Vec | null = null;
  let segs: Seg[] = [];
  const flush = (closed: boolean) => { if (segs.length) paths.push({ segs, closed }); segs = []; };
  for (;;) {
    skip();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++];
    else if (!cmd || cmd === 'z' || cmd === 'Z') throw new Error('Bad path data');
    const rel = cmd !== cmd.toUpperCase(), C = cmd.toUpperCase();
    const pt = () => { const p = v(num(), num()); return rel ? add(cur, p) : p; };
    let nextC: Vec | null = null, nextQ: Vec | null = null;
    const quad = (ctrl: Vec, end: Vec) => {
      segs.push(cubic(cur, add(cur, mul(sub(ctrl, cur), 2 / 3)), add(end, mul(sub(ctrl, end), 2 / 3)), end));
      nextQ = ctrl; cur = end;
    };
    if (C === 'M') { const p = pt(); flush(false); cur = start = p; cmd = rel ? 'l' : 'L'; }
    else if (C === 'L' || C === 'H' || C === 'V') {
      const p = C === 'L' ? pt() : C === 'H' ? v(num() + (rel ? cur.x : 0), cur.y) : v(cur.x, num() + (rel ? cur.y : 0));
      segs.push(line(cur, p)); cur = p;
    } else if (C === 'C' || C === 'S') {
      const c1 = C === 'C' ? pt() : prevC ? sub(mul(cur, 2), prevC) : cur;
      const c2 = pt(), end = pt();
      segs.push(cubic(cur, c1, c2, end)); nextC = c2; cur = end;
    } else if (C === 'Q') { const c = pt(); quad(c, pt()); }
    else if (C === 'T') { const c = prevQ ? sub(mul(cur, 2), prevQ) : cur; quad(c, pt()); }
    else if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), end = pt();
      segs.push(...svgArc(cur, rx, ry, rot, large, sweep, end)); cur = end;
    } else if (C === 'Z') {
      if (dist(cur, start) > 1e-9) segs.push(line(cur, start));
      flush(true); cur = start;
    } else throw new Error(`Unknown path command ${cmd}`);
    prevC = nextC; prevQ = nextQ;
  }
  flush(false);
  return paths;
}
