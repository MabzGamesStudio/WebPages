import { describe, expect, it } from 'vitest';
import { v, TAU } from '../src/geom/vec';
import { arc, line, ellipseCubics } from '../src/geom/segment';
import { findRegion, signedArea } from '../src/geom/region';
import { createShape, defaultStroke, toPaths } from '../src/model/shapes';

const circle = (x: number, y: number, r: number) => [arc(v(x, y), r, 0, Math.PI), arc(v(x, y), r, Math.PI, Math.PI)];
const area = (p: ReturnType<typeof findRegion>) => p!.reduce((a, s) => a + signedArea(s.segs), 0);

describe('region fill on harder input', () => {
  it('handles tangent circles', () => {
    const segs = [...circle(0, 0, 10), ...circle(20, 0, 10)];
    expect(area(findRegion(segs, v(0, 0)))).toBeCloseTo(100 * Math.PI, 6);
    expect(area(findRegion(segs, v(20, 0)))).toBeCloseTo(100 * Math.PI, 6);
  });
  it('handles crossing ellipses', () => {
    const segs = [...ellipseCubics(v(0, 0), 100, 40, 0, 0, TAU), ...ellipseCubics(v(0, 0), 40, 100, 0, 0, TAU)];
    const centre = area(findRegion(segs, v(0, 0)));
    const tip = area(findRegion(segs, v(70, 0)));
    expect(centre + 2 * tip).toBeCloseTo(Math.PI * 4000, 0);
  });
  it('fills a closed function curve cut by a line quickly', () => {
    const heart = createShape({ type: 'function', mode: 'parametric', exprX: '16sin(t)^3', exprY: '13cos(t)-5cos(2t)-2cos(3t)-cos(4t)', t0: 0, t1: TAU, origin: v(0, 0), scale: 10, samples: 200, closed: true }, { fills: [], stroke: defaultStroke() });
    const segs = toPaths(heart).flatMap((p) => p.segs);
    const start = Date.now();
    const whole = area(findRegion(segs, v(10, 0)));
    const cut = [...segs, line(v(-300, 0), v(300, 0))];
    expect(area(findRegion(cut, v(10, -20))) + area(findRegion(cut, v(10, 20)))).toBeCloseTo(whole, 4);
    console.log('ms', Date.now() - start);
  });
});
