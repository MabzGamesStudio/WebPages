import { describe, expect, it } from 'vitest';
import type { AnimatableProperty, EasingName, Keyframe, LinePaint } from '../../types';
import { interpolateValue, isAnimatableProperty, sampleTrack } from './interpolators';

const kf = (time: number, value: unknown, easing: EasingName = 'linear'): Keyframe => ({ time, value, easing });
const solid = (color: string): LinePaint => ({ kind: 'solid', color });
const linear = (stops: Array<[number, string]>, angleDeg = 0): LinePaint => ({
  kind: 'gradient',
  gradient: { kind: 'linear', angleDeg, stops: stops.map(([offset, color]) => ({ offset, color })) },
});

describe('isAnimatableProperty', () => {
  it('accepts the closed set of properties only', () => {
    expect(isAnimatableProperty('opacity')).toBe(true);
    expect(isAnimatableProperty('badge.label.template')).toBe(true);
    expect(isAnimatableProperty('line.dashOffset')).toBe(true);
    expect(isAnimatableProperty('constructor')).toBe(false);
    expect(isAnimatableProperty('__proto__')).toBe(false);
    expect(isAnimatableProperty('shape')).toBe(false);
  });
});

describe('interpolateValue: endpoints', () => {
  it('returns from at t <= 0 / NaN and to at t >= 1 without touching the values', () => {
    const from = { kind: 'solid', color: 'RED' };
    const to = { kind: 'solid', color: 'Blue' };
    expect(interpolateValue('fill', from, to, 0)).toBe(from);
    expect(interpolateValue('fill', from, to, -1)).toBe(from);
    expect(interpolateValue('fill', from, to, Number.NaN)).toBe(from);
    expect(interpolateValue('fill', from, to, 1)).toBe(to);
    expect(interpolateValue('fill', from, to, 2)).toBe(to);
  });
});

describe('interpolateValue: numbers, sizes, offsets', () => {
  it('lerps numeric properties', () => {
    expect(interpolateValue('opacity', 0, 1, 0.25)).toBe(0.25);
    expect(interpolateValue('line.width', 2, 10, 0.5)).toBe(6);
    expect(interpolateValue('tailHead.size', 10, 20, 0.3)).toBeCloseTo(13);
    expect(interpolateValue('line.dashOffset', 0, -8, 0.5)).toBe(-4);
  });

  it('lerps sizes component-wise', () => {
    expect(interpolateValue('size', { w: 10, h: 20 }, { w: 30, h: 60 }, 0.5)).toEqual({ w: 20, h: 40 });
    expect(interpolateValue('badge.size', { w: 0, h: 10 }, { w: 8, h: 30 }, 0.25)).toEqual({ w: 2, h: 15 });
  });

  it('lerps offsets component-wise', () => {
    expect(interpolateValue('offset', { x: 0, y: 10 }, { x: 10, y: -10 }, 0.5)).toEqual({ x: 5, y: 0 });
    expect(interpolateValue('offset', { x: 0, y: 0 }, { x: 8, y: 4 }, 0.25)).toEqual({ x: 2, y: 1 });
  });

  it('flips halfway when a number / size / offset is malformed', () => {
    expect(interpolateValue('opacity', 0, 'x', 0.4)).toBe(0);
    expect(interpolateValue('opacity', 0, 'x', 0.6)).toBe('x');
    expect(interpolateValue('opacity', Number.NaN, 1, 0.6)).toBe(1);
    expect(interpolateValue('opacity', 0, Number.POSITIVE_INFINITY, 0.4)).toBe(0);
    expect(interpolateValue('size', { w: 1 }, { w: 2, h: 2 }, 0.4)).toEqual({ w: 1 });
    expect(interpolateValue('size', { w: 1, h: 1 }, { w: 2, h: 'a' }, 0.6)).toEqual({ w: 2, h: 'a' });
    expect(interpolateValue('offset', null, { x: 1, y: 1 }, 0.4)).toBeNull();
    expect(interpolateValue('offset', { x: 0, y: 0 }, { x: 1, y: Number.NaN }, 0.4)).toEqual({ x: 0, y: 0 });
    expect(interpolateValue('offset', { x: 0, y: 0 }, { x: Number.NaN, y: 1 }, 0.6)).toEqual({ x: Number.NaN, y: 1 });
  });
});

describe('interpolateValue: colors and text', () => {
  it('blends colors in RGBA', () => {
    expect(interpolateValue('shadow.color', '#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(interpolateValue('label.style.color', 'red', 'blue', 0.5)).toBe('#800080');
    expect(interpolateValue('shadow.color', '#ff0000', '#ff000000', 0.5)).toBe('#ff000080');
  });

  it('flips non-color strings and non-strings halfway', () => {
    expect(interpolateValue('shadow.color', 'nope', '#ffffff', 0.4)).toBe('nope');
    expect(interpolateValue('shadow.color', 'nope', '#ffffff', 0.6)).toBe('#ffffff');
    expect(interpolateValue('shadow.color', 5, '#ffffff', 0.4)).toBe(5);
    expect(interpolateValue('shadow.color', '#ffffff', 5, 0.6)).toBe(5);
  });

  it('treats text and image sources as discrete: a flip at the midpoint', () => {
    expect(interpolateValue('label.template', 'A', 'B', 0.49)).toBe('A');
    expect(interpolateValue('label.template', 'A', 'B', 0.5)).toBe('B');
    expect(interpolateValue('badge.label.template', 'A', 'B', 0.9)).toBe('B');
    expect(interpolateValue('image.src', null, 'data:x', 0.2)).toBeNull();
    expect(interpolateValue('image.src', null, 'data:x', 0.8)).toBe('data:x');
    expect(interpolateValue('badge.image.src', 'a.png', 'b.png', 0.3)).toBe('a.png');
  });
});

describe('interpolateValue: paints', () => {
  it('blends two solids', () => {
    expect(interpolateValue('fill', solid('#000000'), solid('#ffffff'), 0.5)).toEqual(solid('#808080'));
    expect(interpolateValue('badge.fill', solid('#ff0000'), solid('#0000ff'), 0.5)).toEqual(solid('#800080'));
  });

  it('keeps none as none', () => {
    expect(interpolateValue('fill', { kind: 'none' }, { kind: 'none' }, 0.5)).toEqual({ kind: 'none' });
  });

  it('fades none <-> solid through transparency', () => {
    expect(interpolateValue('fill', { kind: 'none' }, solid('#ff0000'), 0.5)).toEqual(solid('#ff000080'));
    expect(interpolateValue('stroke.paint', solid('#ff0000'), { kind: 'none' }, 0.5)).toEqual(solid('#ff000080'));
    expect(interpolateValue('stroke.paint', solid('#ff0000'), { kind: 'none' }, 0.25)).toEqual(solid('#ff0000bf'));
  });

  it('blends two linear gradients stop by stop, including the angle', () => {
    const a = linear(
      [
        [0, '#000000'],
        [1, '#ffffff'],
      ],
      0,
    );
    const b = linear(
      [
        [0.5, '#ffffff'],
        [1, '#000000'],
      ],
      90,
    );
    expect(interpolateValue('fill', a, b, 0.5)).toEqual(
      linear(
        [
          [0.25, '#808080'],
          [1, '#808080'],
        ],
        45,
      ),
    );
  });

  it('does not take the short way around the angle', () => {
    const a = linear([[0, '#000000']], 0);
    const b = linear([[0, '#000000']], 360);
    const mid = interpolateValue('fill', a, b, 0.5) as { gradient: { angleDeg: number } };
    expect(mid.gradient.angleDeg).toBe(180);
  });

  it('blends radial gradients: center, radius and stops', () => {
    const a: LinePaint = {
      kind: 'gradient',
      gradient: { kind: 'radial', center: { x: 0, y: 0 }, radius: 0.2, stops: [{ offset: 0, color: '#000000' }] },
    };
    const b: LinePaint = {
      kind: 'gradient',
      gradient: { kind: 'radial', center: { x: 1, y: 0.5 }, radius: 0.6, stops: [{ offset: 1, color: '#ffffff' }] },
    };
    expect(interpolateValue('fill', a, b, 0.5)).toEqual({
      kind: 'gradient',
      gradient: { kind: 'radial', center: { x: 0.5, y: 0.25 }, radius: 0.4, stops: [{ offset: 0.5, color: '#808080' }] },
    });
  });

  it('grows a 2-stop gradient into a 3-stop one by resampling the shorter list', () => {
    const a = linear([
      [0, '#000000'],
      [1, '#ffffff'],
    ]);
    const b = linear([
      [0, '#ff0000'],
      [0.5, '#00ff00'],
      [1, '#0000ff'],
    ]);
    const out = interpolateValue('fill', a, b, 0.5) as { gradient: { stops: Array<{ offset: number; color: string }> } };
    // a at offsets 0 / 0.5 / 1 is #000000 / #808080 / #ffffff
    expect(out.gradient.stops).toEqual([
      { offset: 0, color: '#800000' },
      { offset: 0.5, color: '#40c040' },
      { offset: 1, color: '#8080ff' },
    ]);
  });

  it('resamples in both directions and ignores the order of the stops', () => {
    const shortUnsorted = linear([
      [1, '#ffffff'],
      [0, '#000000'],
    ]);
    const long = linear([
      [0, '#000000'],
      [0.5, '#000000'],
      [1, '#000000'],
    ]);
    const out = interpolateValue('fill', long, shortUnsorted, 0.5) as { gradient: { stops: Array<{ offset: number; color: string }> } };
    expect(out.gradient.stops.map((s) => s.color)).toEqual(['#000000', '#404040', '#808080']);
    expect(out.gradient.stops.map((s) => s.offset)).toEqual([0, 0.5, 1]);
  });

  it('clamps resampled colors outside the shorter list\'s range', () => {
    const narrow = linear([[0.4, '#ff0000']]);
    const wide = linear([
      [0, '#ff0000'],
      [1, '#ff0000'],
    ]);
    const out = interpolateValue('fill', narrow, wide, 0.5) as { gradient: { stops: Array<{ color: string }> } };
    expect(out.gradient.stops.map((s) => s.color)).toEqual(['#ff0000', '#ff0000']);
    const narrowLow = linear([[0.4, '#0000ff']]);
    const out2 = interpolateValue('fill', narrowLow, wide, 1e-9) as { gradient: { stops: Array<{ color: string }> } };
    expect(out2.gradient.stops[0].color).toBe('#0000ff'); // offset 0 is before the only stop
    expect(out2.gradient.stops[1].color).toBe('#0000ff'); // offset 1 is after it
  });

  it('clamps the shorter list\'s last color past its final stop (growing to more stops)', () => {
    const a = linear([
      [0, '#000000'],
      [0.5, '#ffffff'],
    ]);
    const b = linear([
      [0, '#000000'],
      [0.5, '#000000'],
      [1, '#000000'],
    ]);
    const out = interpolateValue('fill', a, b, 0.5) as { gradient: { stops: Array<{ color: string }> } };
    expect(out.gradient.stops.map((s) => s.color)).toEqual(['#000000', '#808080', '#808080']);
  });

  it('resamples between stops that are not one unit apart', () => {
    const a = linear([
      [0.2, '#000000'],
      [0.6, '#ffffff'],
    ]);
    const b = linear([
      [0.2, '#000000'],
      [0.4, '#000000'],
      [0.6, '#000000'],
    ]);
    const out = interpolateValue('fill', a, b, 0.5) as { gradient: { stops: Array<{ color: string }> } };
    // a at 0.4 is halfway between its stops (#808080); half-way to black is #404040
    expect(out.gradient.stops.map((s) => s.color)).toEqual(['#000000', '#404040', '#808080']);
  });

  it('lifts a solid to the gradient: solid -> gradient fades, keeping the gradient geometry', () => {
    const target = linear(
      [
        [0, '#000000'],
        [1, '#ffffff'],
      ],
      45,
    );
    expect(interpolateValue('fill', solid('#ffffff'), target, 0.5)).toEqual(
      linear(
        [
          [0, '#808080'],
          [1, '#ffffff'],
        ],
        45,
      ),
    );
    expect(interpolateValue('fill', target, solid('#ffffff'), 0.5)).toEqual(
      linear(
        [
          [0, '#808080'],
          [1, '#ffffff'],
        ],
        45,
      ),
    );
  });

  it('fades a gradient in from none using transparent copies of its own colors', () => {
    const target = linear([
      [0, '#ff0000'],
      [1, '#0000ff'],
    ]);
    expect(interpolateValue('fill', { kind: 'none' }, target, 0.5)).toEqual(
      linear([
        [0, '#ff000080'],
        [1, '#0000ff80'],
      ]),
    );
    expect(interpolateValue('fill', target, { kind: 'none' }, 0.5)).toEqual(
      linear([
        [0, '#ff000080'],
        [1, '#0000ff80'],
      ]),
    );
  });

  it('blends alongPath gradients and lifts solids onto them', () => {
    const a: LinePaint = {
      kind: 'alongPath',
      stops: [
        { offset: 0, color: '#000000' },
        { offset: 1, color: '#000000' },
      ],
    };
    const b: LinePaint = {
      kind: 'alongPath',
      stops: [
        { offset: 0, color: '#ffffff' },
        { offset: 1, color: '#ffffff' },
      ],
    };
    expect(interpolateValue('line.paint', a, b, 0.5)).toEqual({
      kind: 'alongPath',
      stops: [
        { offset: 0, color: '#808080' },
        { offset: 1, color: '#808080' },
      ],
    });
    expect(interpolateValue('line.paint', solid('#ffffff'), a, 0.5)).toEqual({
      kind: 'alongPath',
      stops: [
        { offset: 0, color: '#808080' },
        { offset: 1, color: '#808080' },
      ],
    });
    expect(interpolateValue('line.paint', { kind: 'none' }, b, 0.5)).toEqual({
      kind: 'alongPath',
      stops: [
        { offset: 0, color: '#ffffff80' },
        { offset: 1, color: '#ffffff80' },
      ],
    });
  });

  it('flips between paints that have no in-between: linear vs radial, gradient vs alongPath', () => {
    const lin = linear([[0, '#000000']]);
    const rad: LinePaint = {
      kind: 'gradient',
      gradient: { kind: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: [{ offset: 0, color: '#ffffff' }] },
    };
    const along: LinePaint = { kind: 'alongPath', stops: [{ offset: 0, color: '#ffffff' }] };
    expect(interpolateValue('fill', lin, rad, 0.4)).toBe(lin);
    expect(interpolateValue('fill', lin, rad, 0.6)).toBe(rad);
    expect(interpolateValue('line.paint', lin, along, 0.4)).toBe(lin);
    expect(interpolateValue('line.paint', lin, along, 0.6)).toBe(along);
  });

  it('flips when a paint is malformed instead of throwing', () => {
    const good = solid('#ffffff');
    const cases: unknown[] = [
      null,
      'red',
      { kind: 'solid' },
      { kind: 'solid', color: 5 },
      { kind: 'blob' },
      { kind: 'alongPath', stops: [] },
      { kind: 'alongPath', stops: [{ offset: 'x', color: '#fff' }] },
      { kind: 'alongPath', stops: [{ offset: 0, color: 5 }] },
      { kind: 'alongPath', stops: [null] },
      { kind: 'alongPath', stops: ['#fff'] },
      { kind: 'gradient' },
      { kind: 'gradient', gradient: { kind: 'linear', stops: [{ offset: 0, color: '#fff' }] } },
      { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 0, stops: [] } },
      { kind: 'gradient', gradient: { kind: 'conic', stops: [{ offset: 0, color: '#fff' }] } },
      { kind: 'gradient', gradient: { kind: 'radial', center: { x: 0 }, radius: 1, stops: [{ offset: 0, color: '#fff' }] } },
      { kind: 'gradient', gradient: { kind: 'radial', center: { x: 0, y: 0 }, radius: 'big', stops: [{ offset: 0, color: '#fff' }] } },
    ];
    for (const bad of cases) {
      expect(interpolateValue('fill', bad, good, 0.4)).toBe(bad);
      expect(interpolateValue('fill', good, bad, 0.6)).toBe(bad);
    }
  });

  it('does not mutate its inputs', () => {
    const a = linear([
      [0, '#000000'],
      [1, '#ffffff'],
    ]);
    const b = linear([
      [0, '#ff0000'],
      [0.5, '#00ff00'],
      [1, '#0000ff'],
    ]);
    const before = JSON.stringify([a, b]);
    interpolateValue('fill', a, b, 0.3);
    interpolateValue('fill', b, a, 0.3);
    expect(JSON.stringify([a, b])).toBe(before);
  });
});

describe('interpolateValue: unknown properties', () => {
  it('falls back to a halfway flip', () => {
    expect(interpolateValue('constructor' as AnimatableProperty, 1, 2, 0.4)).toBe(1);
    expect(interpolateValue('wobble' as AnimatableProperty, 1, 2, 0.6)).toBe(2);
  });
});

describe('sampleTrack', () => {
  const op = (frames: Keyframe[], t: number) => sampleTrack('opacity', frames, t);

  it('returns undefined for a track without keyframes', () => {
    expect(op([], 0.5)).toBeUndefined();
  });

  it('a single keyframe holds everywhere', () => {
    expect(op([kf(0.5, 0.7)], 0)).toBe(0.7);
    expect(op([kf(0.5, 0.7)], 0.5)).toBe(0.7);
    expect(op([kf(0.5, 0.7)], 1)).toBe(0.7);
  });

  it('holds the end values before the first and after the last keyframe', () => {
    const frames = [kf(0.2, 0.1), kf(0.8, 0.9)];
    expect(op(frames, 0)).toBe(0.1);
    expect(op(frames, 0.2)).toBe(0.1);
    expect(op(frames, 0.8)).toBe(0.9);
    expect(op(frames, 1)).toBe(0.9);
    expect(op(frames, 5)).toBe(0.9);
    expect(op(frames, -5)).toBe(0.1);
  });

  it('interpolates inside a segment using local progress', () => {
    const frames = [kf(0.2, 0), kf(0.6, 100)];
    expect(op(frames, 0.4)).toBeCloseTo(50);
    expect(op(frames, 0.3)).toBeCloseTo(25);
    expect(op(frames, 0.5)).toBeCloseTo(75);
  });

  it('eases each segment with the EARLIER keyframe\'s easing', () => {
    const frames = [kf(0, 0, 'easeIn'), kf(0.5, 100, 'linear'), kf(1, 200, 'step')];
    expect(op(frames, 0.25)).toBeCloseTo(25); // easeIn(0.5) = 0.25 of 0..100
    expect(op(frames, 0.75)).toBeCloseTo(150); // linear from the middle keyframe
    // The last keyframe's own easing is never used.
    expect(op([kf(0, 0, 'linear'), kf(1, 10, 'step')], 0.5)).toBeCloseTo(5);
    // 'step' holds the earlier value for the whole segment.
    expect(op([kf(0, 0, 'step'), kf(1, 10, 'linear')], 0.99)).toBe(0);
  });

  it('works with unsorted keyframes and ignores keyframes with non-finite time', () => {
    const frames = [kf(1, 10), kf(Number.NaN, 999), kf(0, 0), kf(Number.POSITIVE_INFINITY, 555)];
    expect(op(frames, 0.5)).toBeCloseTo(5);
    expect(op(frames, 1)).toBe(10);
    expect(op([kf(Number.NaN, 1)], 0.5)).toBeUndefined();
  });

  it('does not reorder the caller\'s array', () => {
    const frames = [kf(1, 10), kf(0, 0)];
    op(frames, 0.5);
    expect(frames.map((f) => f.time)).toEqual([1, 0]);
  });

  it('two keyframes at the same time make a hard jump; the later one wins from that time on', () => {
    const frames = [kf(0, 0), kf(0.5, 10), kf(0.5, 50), kf(1, 100)];
    expect(op(frames, 0.25)).toBeCloseTo(5);
    expect(op(frames, 0.5)).toBe(50);
    expect(op(frames, 0.75)).toBeCloseTo(75);
    // duplicate at the very end
    expect(op([kf(0, 0), kf(1, 10), kf(1, 20)], 1)).toBe(20);
    // duplicate at the very start
    expect(op([kf(0, 5), kf(0, 6), kf(1, 10)], 0)).toBe(5);
    expect(op([kf(0, 5), kf(0, 6), kf(1, 10)], 0.5)).toBeCloseTo(8);
  });

  it('treats a NaN time as the start', () => {
    expect(op([kf(0, 1), kf(1, 2)], Number.NaN)).toBe(1);
    expect(op([kf(0.5, 1), kf(1, 2)], Number.NaN)).toBe(1);
  });

  it('samples property-specific values: colors and text', () => {
    const colors = [kf(0, '#000000'), kf(1, '#ffffff')];
    expect(sampleTrack('shadow.color', colors, 0.5)).toBe('#808080');
    const text = [kf(0, 'one', 'step'), kf(0.5, 'two', 'step'), kf(1, 'three', 'step')];
    expect(sampleTrack('label.template', text, 0.49)).toBe('one');
    expect(sampleTrack('label.template', text, 0.5)).toBe('two');
    expect(sampleTrack('label.template', text, 0.99)).toBe('two');
    expect(sampleTrack('label.template', text, 1)).toBe('three');
  });
});
