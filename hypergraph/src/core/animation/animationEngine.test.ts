import { describe, expect, it } from 'vitest';
import type { AnimationDef, AnimationTrack, EasingName, Id, Keyframe } from '../../types';
import { createStyleResolver } from '../appearance/resolve';
import { createSubgraph, removeObjects, updateEdge, updateNode } from '../model/mutations';
import { setTagStyle } from '../registry/projectRegistry';
import { createHarness } from '../testing/harness';
import { AnimationEngine, sampleAnimation, totalDurationMs } from './animationEngine';

/* ---------------------------------------------------------------- builders */

const kf = (time: number, value: unknown, easing: EasingName = 'linear'): Keyframe => ({ time, value, easing });
const track = (property: AnimationTrack['property'], ...keyframes: Keyframe[]): AnimationTrack => ({
  id: `t-${property}`,
  property,
  keyframes,
});

function anim(overrides: Partial<AnimationDef> & { id?: Id } = {}): AnimationDef {
  return {
    id: 'a1',
    name: 'Fade',
    durationMs: 1000,
    delayMs: 0,
    loop: 'once',
    iterations: 1,
    start: { kind: 'manual' },
    tracks: [track('opacity', kf(0, 0), kf(1, 1))],
    ...overrides,
  };
}

/** Project with node A, node B and edge E (A -> B) in the root view. */
function setup(animations: { A?: AnimationDef[]; E?: AnimationDef[] } = {}) {
  const h = createHarness();
  const A = h.node('A');
  const B = h.node('B', 100, 0);
  const E = h.edge(A, B);
  h.run('Animations', (d) => {
    if (animations.A) updateNode(d, h.rootId, A.id, { appearance: { animations: animations.A } });
    if (animations.E) updateEdge(d, h.rootId, E.id, { appearance: { animations: animations.E } });
  });
  return { h, A, B, E };
}

/* ----------------------------------------------------------- pure sampling */

describe('totalDurationMs', () => {
  it('is delay + iterations x duration', () => {
    expect(totalDurationMs(anim({ delayMs: 200, durationMs: 1000 }))).toBe(1200);
    expect(totalDurationMs(anim({ delayMs: 100, durationMs: 500, loop: 'loop', iterations: 3 }))).toBe(1600);
    expect(totalDurationMs(anim({ durationMs: 400, loop: 'pingPong', iterations: 2.5 }))).toBe(1000);
  });

  it('ignores the iteration count for `once`', () => {
    expect(totalDurationMs(anim({ durationMs: 300, loop: 'once', iterations: 9 }))).toBe(300);
  });

  it('is Infinity for endless loops, but only the delay when nothing can run', () => {
    expect(totalDurationMs(anim({ loop: 'loop', iterations: 'infinite' }))).toBe(Number.POSITIVE_INFINITY);
    expect(totalDurationMs(anim({ delayMs: 50, durationMs: 0, loop: 'loop', iterations: 'infinite' }))).toBe(50);
    expect(totalDurationMs(anim({ delayMs: 50, durationMs: 100, loop: 'loop', iterations: 0 }))).toBe(50);
  });

  it('repairs bad numbers: negative / NaN delay and duration count as 0, NaN iterations as 1', () => {
    expect(totalDurationMs(anim({ delayMs: -5, durationMs: 100 }))).toBe(100);
    expect(totalDurationMs(anim({ delayMs: Number.NaN, durationMs: 100 }))).toBe(100);
    expect(totalDurationMs(anim({ durationMs: -100 }))).toBe(0);
    expect(totalDurationMs(anim({ durationMs: 100, loop: 'loop', iterations: Number.NaN }))).toBe(100);
    expect(totalDurationMs(anim({ durationMs: 100, loop: 'loop', iterations: -3 }))).toBe(0);
  });
});

describe('sampleAnimation', () => {
  const fade = (over: Partial<AnimationDef> = {}) => anim(over);
  const opacityAt = (def: AnimationDef, ms: number) => sampleAnimation(def, ms)?.opacity;

  it('plays once from the first to the last keyframe, then reports finished', () => {
    const def = fade();
    expect(opacityAt(def, 0)).toBe(0);
    expect(opacityAt(def, 250)).toBeCloseTo(0.25);
    expect(opacityAt(def, 999)).toBeCloseTo(0.999);
    expect(sampleAnimation(def, 1000)).toBeNull();
    expect(sampleAnimation(def, 5000)).toBeNull();
  });

  it('holds the first pose during the delay, then starts', () => {
    const def = fade({ delayMs: 400 });
    expect(opacityAt(def, 0)).toBe(0);
    expect(opacityAt(def, 399)).toBe(0);
    expect(opacityAt(def, 400)).toBe(0);
    expect(opacityAt(def, 900)).toBeCloseTo(0.5);
    expect(sampleAnimation(def, 1399)).not.toBeNull();
    expect(sampleAnimation(def, 1400)).toBeNull();
  });

  it('loops: the iteration restarts at the first keyframe', () => {
    const def = fade({ loop: 'loop', iterations: 3 });
    expect(opacityAt(def, 1250)).toBeCloseTo(0.25);
    expect(opacityAt(def, 2750)).toBeCloseTo(0.75);
    expect(opacityAt(def, 2999)).toBeCloseTo(0.999);
    expect(sampleAnimation(def, 3000)).toBeNull();
  });

  it('pingPong plays every odd iteration backwards', () => {
    const def = fade({ loop: 'pingPong', iterations: 4 });
    expect(opacityAt(def, 250)).toBeCloseTo(0.25);
    expect(opacityAt(def, 1250)).toBeCloseTo(0.75);
    expect(opacityAt(def, 2250)).toBeCloseTo(0.25);
    expect(opacityAt(def, 3250)).toBeCloseTo(0.75);
    expect(sampleAnimation(def, 4000)).toBeNull();
  });

  it('`loop` does not reverse', () => {
    const def = fade({ loop: 'loop', iterations: 2 });
    expect(opacityAt(def, 1250)).toBeCloseTo(0.25);
  });

  it('infinite loops never finish', () => {
    const def = fade({ loop: 'loop', iterations: 'infinite' });
    expect(opacityAt(def, 1e9 + 250)).toBeCloseTo(0.25);
    expect(sampleAnimation(def, Number.MAX_SAFE_INTEGER)).not.toBeNull();
  });

  it('fractional iteration counts end mid-cycle', () => {
    const def = fade({ loop: 'loop', iterations: 1.5 });
    expect(opacityAt(def, 1499)).toBeCloseTo(0.499);
    expect(sampleAnimation(def, 1500)).toBeNull();
    const ping = fade({ loop: 'pingPong', iterations: 1.5 });
    expect(opacityAt(ping, 1250)).toBeCloseTo(0.75); // second iteration runs backwards
  });

  it('`once` ignores the iteration count', () => {
    const def = fade({ loop: 'once', iterations: 5 });
    expect(sampleAnimation(def, 1000)).toBeNull();
    expect(sampleAnimation(def, 999)).not.toBeNull();
  });

  it('cannot run with zero duration or zero iterations', () => {
    expect(sampleAnimation(fade({ durationMs: 0 }), 0)).toBeNull();
    expect(sampleAnimation(fade({ durationMs: -10 }), 5)).toBeNull();
    expect(sampleAnimation(fade({ loop: 'loop', iterations: 0 }), 0)).toBeNull();
    expect(sampleAnimation(fade({ loop: 'loop', iterations: -2 }), 0)).toBeNull();
    expect(sampleAnimation(fade({ loop: 'loop', iterations: Number.NaN }), 500)).not.toBeNull(); // NaN -> 1
    expect(sampleAnimation(fade({ loop: 'loop', iterations: Number.NaN }), 1000)).toBeNull();
  });

  it('a bad elapsed time shows the first pose', () => {
    expect(opacityAt(fade(), Number.NaN)).toBe(0);
    expect(opacityAt(fade(), -50)).toBe(0);
  });

  it('collects every track, skips unknown properties and empty tracks, and lets a later track win', () => {
    const def = fade({
      tracks: [
        track('opacity', kf(0, 0), kf(1, 1)),
        track('line.width', kf(0, 2), kf(1, 6)),
        track('opacity', kf(0, 0.5), kf(1, 0.5)),
        { id: 'x', property: 'constructor' as never, keyframes: [kf(0, 1)] },
        { id: 'y', property: '__proto__' as never, keyframes: [kf(0, { polluted: true })] },
        track('size'),
      ],
    });
    const out = sampleAnimation(def, 500);
    expect(out).toEqual({ opacity: 0.5, 'line.width': 4 });
    expect(Object.keys(out ?? {})).not.toContain('size');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('an animation without tracks plays and produces an empty override set', () => {
    expect(sampleAnimation(fade({ tracks: [] }), 100)).toEqual({});
  });
});

/* ------------------------------------------------------------------ engine */

describe('AnimationEngine playback', () => {
  it('starts idle', () => {
    const { h } = setup();
    const engine = new AnimationEngine();
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 0).size).toBe(0);
  });

  it('plays an animation of a node and reports overrides keyed by object id', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 1000);
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 1000).get(A.id)).toEqual({ opacity: 0 });
    expect(engine.tick(h.project, 1500).get(A.id)).toEqual({ opacity: 0.5 });
    expect(engine.tick(h.project, 1500).size).toBe(1);
  });

  it('drops a finished animation and goes idle (the object returns to its stored look)', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    expect(engine.tick(h.project, 999).has(A.id)).toBe(true);
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 1000).has(A.id)).toBe(false);
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 1100).size).toBe(0);
  });

  it('a clock earlier than the start counts as time zero', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 5000);
    expect(engine.tick(h.project, 100).get(A.id)).toEqual({ opacity: 0 });
  });

  it('drives edges too, including the badge', () => {
    const { h, E } = setup({
      E: [anim({ tracks: [track('line.width', kf(0, 2), kf(1, 10)), track('badge.size', kf(0, { w: 10, h: 10 }), kf(1, { w: 30, h: 50 }))] })],
    });
    const engine = new AnimationEngine();
    engine.play(E.id, 'a1', 0);
    const overrides = engine.tick(h.project, 500);
    expect(overrides.get(E.id)).toEqual({ 'line.width': 6, 'badge.size': { w: 20, h: 30 } });

    const resolved = createStyleResolver(h.project, overrides).edge(h.view().edges[E.id]);
    expect(resolved.line.width).toBe(6);
    expect(resolved.badge.size).toEqual({ w: 20, h: 30 });
  });

  it('feeds createStyleResolver: the resolved node look changes, the stored one does not', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    const overrides = engine.tick(h.project, 250);
    const node = h.view().nodes[A.id];
    expect(createStyleResolver(h.project, overrides).node(node).opacity).toBe(0.25);
    expect(node.appearance.opacity).toBeUndefined();
    expect(createStyleResolver(h.project).node(node).opacity).toBe(1);
  });

  it('an animation without tracks keeps the engine busy but reports no overrides', () => {
    const { h, A } = setup({ A: [anim({ tracks: [] })] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    expect(engine.tick(h.project, 100).size).toBe(0);
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 1000).size).toBe(0);
    expect(engine.isAnimating()).toBe(false);
  });

  it('restarting resets the clock', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(A.id, 'a1', 800);
    expect(engine.tick(h.project, 900).get(A.id)).toEqual({ opacity: 0.1 });
    engine.tick(h.project, 1800); // finished: would be gone without the restart
    expect(engine.isAnimating()).toBe(false);
  });

  it('restarting a paused animation replaces the frozen record instead of leaving it behind', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.pause(A.id, 500);
    engine.play(A.id, 'a1', 1000);
    expect(engine.tick(h.project, 1100).get(A.id)).toEqual({ opacity: 0.1 });
    expect(engine.tick(h.project, 2000).has(A.id)).toBe(false); // finished: nothing frozen remains
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 2100).size).toBe(0);
  });

  it('restarting an animation does not keep a duplicate', () => {
    const { h, A } = setup({ A: [anim({ loop: 'loop', iterations: 'infinite' })] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(A.id, 'a1', 0);
    engine.stop(A.id, 'a1');
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 10).size).toBe(0);
  });

  it('merges simultaneous animations; the one started last wins a shared property', () => {
    const first = anim({ id: 'first', tracks: [track('opacity', kf(0, 0.2), kf(1, 0.2)), track('line.width', kf(0, 1), kf(1, 1))] });
    const second = anim({ id: 'second', tracks: [track('opacity', kf(0, 0.8), kf(1, 0.8))] });
    const { h, A } = setup({ A: [first, second] });

    const engine = new AnimationEngine();
    engine.play(A.id, 'first', 0);
    engine.play(A.id, 'second', 0);
    expect(engine.tick(h.project, 100).get(A.id)).toEqual({ opacity: 0.8, 'line.width': 1 });

    const reversed = new AnimationEngine();
    reversed.play(A.id, 'second', 0);
    reversed.play(A.id, 'first', 0);
    expect(reversed.tick(h.project, 100).get(A.id)).toEqual({ opacity: 0.2, 'line.width': 1 });

    // restarting the earlier one makes it the latest
    engine.play(A.id, 'first', 50);
    expect(engine.tick(h.project, 100).get(A.id)).toEqual({ opacity: 0.2, 'line.width': 1 });
  });

  it('animates several objects independently', () => {
    const { h, A, E } = setup({ A: [anim()], E: [anim({ tracks: [track('line.width', kf(0, 0), kf(1, 8))], durationMs: 2000 })] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(E.id, 'a1', 0);
    const out = engine.tick(h.project, 1000);
    expect(out.get(A.id)).toBeUndefined(); // A (1 s) has just finished
    expect(out.get(E.id)).toEqual({ 'line.width': 4 });
  });

  it('keeps unfinished animations playing when a neighbour finishes', () => {
    const { h, A } = setup({
      A: [anim({ id: 'short', durationMs: 100 }), anim({ id: 'long', durationMs: 1000, tracks: [track('line.width' as never, kf(0, 0), kf(1, 10))] })],
    });
    const engine = new AnimationEngine();
    engine.play(A.id, 'short', 0);
    engine.play(A.id, 'long', 0);
    engine.tick(h.project, 200);
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ 'line.width': 5 });
  });
});

describe('AnimationEngine stop / pause / resume / clear', () => {
  const endless = anim({ loop: 'loop', iterations: 'infinite' });

  it('stop(object, animation) removes only that animation', () => {
    const { h, A } = setup({ A: [endless, { ...endless, id: 'a2', tracks: [track('line.width' as never, kf(0, 0), kf(1, 10))] }] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(A.id, 'a2', 0);
    engine.stop(A.id, 'a1');
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ 'line.width': 5 });
  });

  it('stop(object) removes every animation of that object and leaves other objects alone', () => {
    const { h, A, B } = setup({ A: [endless, { ...endless, id: 'a2' }] });
    h.run('B anim', (d) => updateNode(d, h.rootId, B.id, { appearance: { animations: [endless] } }));
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(A.id, 'a2', 0);
    engine.play(B.id, 'a1', 0);
    engine.stop(A.id);
    const out = engine.tick(h.project, 250);
    expect([...out.keys()]).toEqual([B.id]);
  });

  it('stop() of something that is not playing is harmless', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.stop('nobody');
    engine.stop(A.id, 'other');
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 100).size).toBe(1);
  });

  it('pause freezes the pose and stops asking for frames', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.pause(A.id, 250);
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 250).get(A.id)).toEqual({ opacity: 0.25 });
    expect(engine.tick(h.project, 9000).get(A.id)).toEqual({ opacity: 0.25 }); // still frozen
  });

  it('resume continues from the frozen pose; paused time does not count', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.pause(A.id, 250);
    engine.resume(A.id, 5000);
    expect(engine.isAnimating()).toBe(true);
    expect(engine.tick(h.project, 5000).get(A.id)).toEqual({ opacity: 0.25 });
    expect(engine.tick(h.project, 5250).get(A.id)).toEqual({ opacity: 0.5 });
  });

  it('pausing twice keeps the first pause time; resuming a playing animation changes nothing', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.resume(A.id, 100); // not paused: no-op
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ opacity: 0.5 });
    engine.pause(A.id, 500);
    engine.pause(A.id, 900); // already paused: ignored
    expect(engine.tick(h.project, 1000).get(A.id)).toEqual({ opacity: 0.5 });
    engine.resume(A.id, 1000);
    engine.resume(A.id, 2000); // already resumed: ignored
    expect(engine.tick(h.project, 1250).get(A.id)).toEqual({ opacity: 0.75 });
  });

  it('pause / resume can target one animation of an object', () => {
    const second = { ...endless, id: 'a2', tracks: [track('line.width' as never, kf(0, 0), kf(1, 10))] };
    const { h, A } = setup({ A: [endless, second] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(A.id, 'a2', 0);
    engine.pause(A.id, 500, 'a2');
    expect(engine.isAnimating()).toBe(true); // a1 still runs
    expect(engine.tick(h.project, 750).get(A.id)).toEqual({ opacity: 0.75, 'line.width': 5 });
    engine.resume(A.id, 1000, 'a2');
    expect(engine.tick(h.project, 1250).get(A.id)).toEqual({ opacity: 0.25, 'line.width': 7.5 });
  });

  it('resume leaves other objects that are paused alone', () => {
    const { h, A, B } = setup({ A: [endless] });
    h.run('B anim', (d) => updateNode(d, h.rootId, B.id, { appearance: { animations: [endless] } }));
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(B.id, 'a1', 0);
    engine.pause(A.id, 100);
    engine.pause(B.id, 100);
    engine.resume(B.id, 600);
    expect(engine.tick(h.project, 700).get(B.id)).toEqual({ opacity: 0.2 });
    expect(engine.tick(h.project, 700).get(A.id)).toEqual({ opacity: 0.1 }); // still frozen
    engine.resume(A.id, 800, 'other'); // wrong animation id: nothing happens
    expect(engine.tick(h.project, 900).get(A.id)).toEqual({ opacity: 0.1 });
  });

  it('pause / resume only touch the named object', () => {
    const { h, A, B } = setup({ A: [endless] });
    h.run('B anim', (d) => updateNode(d, h.rootId, B.id, { appearance: { animations: [endless] } }));
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(B.id, 'a1', 0);
    engine.pause(A.id, 100);
    expect(engine.tick(h.project, 500).get(B.id)).toEqual({ opacity: 0.5 });
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ opacity: 0.1 });
    engine.resume(B.id, 600); // B was not paused
    expect(engine.tick(h.project, 700).get(B.id)).toEqual({ opacity: 0.7 });
  });

  it('a paused animation that was only paused still finishes once resumed', () => {
    const { h, A } = setup({ A: [anim()] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.pause(A.id, 500);
    engine.resume(A.id, 10_000);
    expect(engine.tick(h.project, 10_400).has(A.id)).toBe(true);
    expect(engine.tick(h.project, 10_500).has(A.id)).toBe(false);
  });

  it('clear drops everything', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.clear();
    expect(engine.isAnimating()).toBe(false);
    expect(engine.tick(h.project, 10).size).toBe(0);
  });
});

describe('AnimationEngine housekeeping', () => {
  const endless = anim({ loop: 'loop', iterations: 'infinite' });

  it('forgets animations whose object was deleted', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    h.run('Delete', (d) => removeObjects(d, h.rootId, [{ kind: 'node', id: A.id }]));
    expect(engine.tick(h.project, 100).size).toBe(0);
    expect(engine.isAnimating()).toBe(false);
  });

  it('forgets animations whose definition was removed or renamed', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    h.run('Remove def', (d) => updateNode(d, h.rootId, A.id, { appearance: { animations: [] } }));
    expect(engine.tick(h.project, 100).size).toBe(0);
    expect(engine.isAnimating()).toBe(false);

    const missing = new AnimationEngine();
    missing.play(A.id, 'no-such-animation', 0);
    expect(missing.tick(h.project, 10).size).toBe(0);
    expect(missing.isAnimating()).toBe(false);
  });

  it('picks up edits to a running animation on the next tick', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ opacity: 0.5 });
    h.run('Edit', (d) =>
      updateNode(d, h.rootId, A.id, { appearance: { animations: [{ ...endless, tracks: [track('opacity', kf(0, 0), kf(1, 0.5))] }] } }),
    );
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ opacity: 0.25 });
  });

  it('plays animations that come from a shared tag style', () => {
    const { h, A } = setup();
    h.run('Tag', (d) => {
      setTagStyle(d, 'pulse', { node: { animations: [endless] } });
      updateNode(d, h.rootId, A.id, { tags: ['pulse'] });
    });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    expect(engine.tick(h.project, 500).get(A.id)).toEqual({ opacity: 0.5 });
  });

  it('animationsEnabled = false drops all animations and yields no overrides', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    h.run('Off', (d) => {
      d.settings.animationsEnabled = false;
    });
    expect(engine.tick(h.project, 100).size).toBe(0);
    expect(engine.isAnimating()).toBe(false);
    h.run('On', (d) => {
      d.settings.animationsEnabled = true;
    });
    expect(engine.tick(h.project, 200).size).toBe(0); // not resurrected
  });
});

describe('AnimationEngine.startMatching', () => {
  const onEnter = (id: string, extra: Partial<AnimationDef> = {}) =>
    anim({ id, start: { kind: 'onViewEnter' }, loop: 'loop', iterations: 'infinite', ...extra });
  const onEvent = (id: string, event: string) =>
    anim({ id, start: { kind: 'onTrigger', event }, loop: 'loop', iterations: 'infinite' });

  it('starts onViewEnter animations of nodes and edges in that view, not manual ones', () => {
    const { h, A, B, E } = setup({
      A: [onEnter('enter'), anim({ id: 'manual' })],
      E: [onEnter('enter')],
    });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    const out = engine.tick(h.project, 500);
    expect(out.get(A.id)).toEqual({ opacity: 0.5 });
    expect(out.has(E.id)).toBe(true);
    expect(out.has(B.id)).toBe(false);
    engine.stop(A.id, 'enter');
    engine.stop(E.id, 'enter');
    expect(engine.isAnimating()).toBe(false); // the manual one was never started
  });

  it('starts onTrigger animations only for the matching event name', () => {
    const { h, A, B } = setup({ A: [onEvent('hit', 'hit')] });
    h.run('B', (d) => updateNode(d, h.rootId, B.id, { appearance: { animations: [onEvent('miss', 'miss'), onEnter('enter')] } }));
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onTrigger', event: 'hit' }, 0);
    expect([...engine.tick(h.project, 100).keys()]).toEqual([A.id]);
  });

  it('onViewEnter and onTrigger starts do not cross over', () => {
    const { h, A } = setup({ A: [onEnter('enter'), onEvent('hit', 'hit')] });
    const enterOnly = new AnimationEngine();
    enterOnly.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    enterOnly.stop(A.id, 'enter');
    expect(enterOnly.isAnimating()).toBe(false);

    const hitOnly = new AnimationEngine();
    hitOnly.startMatching(h.project, h.rootId, { kind: 'onTrigger', event: 'hit' }, 0);
    hitOnly.stop(A.id, 'hit');
    expect(hitOnly.isAnimating()).toBe(false);

    const wrong = new AnimationEngine();
    wrong.startMatching(h.project, h.rootId, { kind: 'onTrigger', event: 'enter' }, 0);
    expect(wrong.isAnimating()).toBe(false);
  });

  it('a malformed onTrigger start without an event name never matches onViewEnter', () => {
    const broken = anim({ id: 'broken', start: { kind: 'onTrigger' } as never });
    const { h } = setup({ A: [broken] });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    expect(engine.isAnimating()).toBe(false);
  });

  it('limits the start to the given object ids', () => {
    const { h, B } = setup({ A: [onEvent('hit', 'hit')] });
    h.run('B', (d) => updateNode(d, h.rootId, B.id, { appearance: { animations: [onEvent('hit', 'hit')] } }));
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onTrigger', event: 'hit' }, 0, new Set([B.id]));
    expect([...engine.tick(h.project, 100).keys()]).toEqual([B.id]);

    const none = new AnimationEngine();
    none.startMatching(h.project, h.rootId, { kind: 'onTrigger', event: 'hit' }, 0, new Set());
    expect(none.isAnimating()).toBe(false);
  });

  it('only looks at the given view', () => {
    const { h, A } = setup({ A: [onEnter('enter')] });
    let childId = '';
    h.run('Subgraph', (d) => {
      childId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, childId, { kind: 'onViewEnter' }, 0);
    expect(engine.isAnimating()).toBe(false); // A lives in the root view
    engine.startMatching(h.project, 'no-such-view', { kind: 'onViewEnter' }, 0);
    expect(engine.isAnimating()).toBe(false);
  });

  it('restarts an animation that is already running', () => {
    const { h, A } = setup({ A: [onEnter('enter')] });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 600);
    expect(engine.tick(h.project, 700).get(A.id)).toEqual({ opacity: 0.1 });
  });

  it('does nothing while animations are disabled', () => {
    const { h } = setup({ A: [onEnter('enter')] });
    h.run('Off', (d) => {
      d.settings.animationsEnabled = false;
    });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    expect(engine.isAnimating()).toBe(false);
  });

  it('honours the delay of an entry animation (first pose during the delay)', () => {
    const { h, A } = setup({ A: [onEnter('enter', { delayMs: 500, loop: 'once', iterations: 1 })] });
    const engine = new AnimationEngine();
    engine.startMatching(h.project, h.rootId, { kind: 'onViewEnter' }, 0);
    expect(engine.tick(h.project, 100).get(A.id)).toEqual({ opacity: 0 });
    expect(engine.tick(h.project, 1000).get(A.id)).toEqual({ opacity: 0.5 });
  });
});

describe('AnimationEngine.stopInView', () => {
  it('stops animations of objects in that view only', () => {
    const endless = anim({ loop: 'loop', iterations: 'infinite' });
    const { h, A, B } = setup({ A: [endless] });
    let childId = '';
    h.run('Subgraph', (d) => {
      childId = createSubgraph(d, h.rootId, { kind: 'node', id: B.id });
    });
    const child = h.node('C', 0, 0, childId);
    h.run('C anim', (d) => updateNode(d, childId, child.id, { appearance: { animations: [endless] } }));

    const engine = new AnimationEngine();
    engine.play(A.id, 'a1', 0);
    engine.play(child.id, 'a1', 0);
    engine.stopInView(h.project, childId);
    expect([...engine.tick(h.project, 100).keys()]).toEqual([A.id]);

    engine.stopInView(h.project, h.rootId);
    expect(engine.isAnimating()).toBe(false);
  });

  it('stops edge animations of the view too, and ignores unknown views', () => {
    const endless = anim({ loop: 'loop', iterations: 'infinite' });
    const { h, E } = setup({ E: [endless] });
    const engine = new AnimationEngine();
    engine.play(E.id, 'a1', 0);
    engine.stopInView(h.project, 'no-such-view');
    expect(engine.isAnimating()).toBe(true);
    engine.stopInView(h.project, h.rootId);
    expect(engine.isAnimating()).toBe(false);
  });
});

describe('AnimationEngine.setProperty (values set by scripts)', () => {
  const endless = anim({ loop: 'loop', iterations: 'infinite' });

  it('shows the value until the object is stopped, without keeping the engine busy', () => {
    const { h, A } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.4);
    expect(engine.isAnimating()).toBe(false); // nothing moves, so no frames are needed
    expect(engine.tick(h.project, 0).get(A.id)).toEqual({ opacity: 0.4 });
    expect(engine.tick(h.project, 5000).get(A.id)).toEqual({ opacity: 0.4 });
    engine.stop(A.id);
    expect(engine.tick(h.project, 6000).size).toBe(0);
  });

  it('keeps earlier properties when another one is set, and a later value replaces an earlier one', () => {
    const { h, A } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.4);
    engine.setProperty(A.id, 'stroke.width', 6);
    engine.setProperty(A.id, 'opacity', 0.9);
    expect(engine.tick(h.project, 0).get(A.id)).toEqual({ opacity: 0.9, 'stroke.width': 6 });
  });

  it('feeds the style resolver, and the stored appearance does not change', () => {
    const { h, A } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.25);
    const styles = createStyleResolver(h.project, engine.tick(h.project, 0));
    expect(styles.node(h.view().nodes[A.id]).opacity).toBe(0.25);
    expect(h.view().nodes[A.id].appearance.opacity).toBeUndefined();
  });

  it('a running animation wins over a script value for the same property, the other properties stay', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.9);
    engine.setProperty(A.id, 'stroke.width', 6);
    engine.play(A.id, 'a1', 0);
    expect(engine.tick(h.project, 250).get(A.id)).toEqual({ opacity: 0.25, 'stroke.width': 6 });
  });

  it('stop(object, animation) leaves script values alone; stop(object) removes them with the animations', () => {
    const { h, A } = setup({ A: [endless] });
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'stroke.width', 6);
    engine.play(A.id, 'a1', 0);
    engine.stop(A.id, 'a1');
    expect(engine.tick(h.project, 10).get(A.id)).toEqual({ 'stroke.width': 6 });
    engine.play(A.id, 'a1', 0);
    engine.stop(A.id);
    expect(engine.tick(h.project, 10).size).toBe(0);
  });

  it('only touches the named object', () => {
    const { h, A, B } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.1);
    engine.setProperty(B.id, 'opacity', 0.2);
    engine.stop(A.id);
    expect([...engine.tick(h.project, 0)]).toEqual([[B.id, { opacity: 0.2 }]]);
  });

  it('also reaches edges, and forgets objects that were deleted', () => {
    const { h, A, E } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(E.id, 'line.width', 5);
    engine.setProperty(A.id, 'opacity', 0.5);
    expect(engine.tick(h.project, 0).get(E.id)).toEqual({ 'line.width': 5 });
    h.run('Delete', (d) => {
      removeObjects(d, h.rootId, [{ kind: 'node', id: A.id }]);
    });
    expect([...engine.tick(h.project, 10).keys()]).toEqual([]); // the edge went with its node
    engine.setProperty(A.id, 'opacity', 0.5); // set again after the delete: still unknown
    expect(engine.tick(h.project, 20).size).toBe(0);
  });

  it('clear() and disabling animations drop script values too, for good', () => {
    const { h, A } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.5);
    engine.clear();
    expect(engine.tick(h.project, 0).size).toBe(0);

    engine.setProperty(A.id, 'opacity', 0.5);
    h.run('Off', (d) => {
      d.settings.animationsEnabled = false;
    });
    expect(engine.tick(h.project, 0).size).toBe(0);
    h.run('On', (d) => {
      d.settings.animationsEnabled = true;
    });
    expect(engine.tick(h.project, 10).size).toBe(0);
  });

  it('stopInView drops the values of that view only', () => {
    const { h, A } = setup();
    let inner = '';
    h.run('Subgraph', (d) => {
      inner = createSubgraph(d, h.rootId, { kind: 'node', id: A.id }, 'Inside');
    });
    const insideNode = h.node('Inner', 0, 0, inner);
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 0.5);
    engine.setProperty(insideNode.id, 'opacity', 0.6);
    engine.stopInView(h.project, inner);
    expect([...engine.tick(h.project, 0)]).toEqual([[A.id, { opacity: 0.5 }]]);
  });

  it('ignores a value of the wrong type when it is applied, and the object keeps its look', () => {
    const { h, A } = setup();
    const engine = new AnimationEngine();
    engine.setProperty(A.id, 'opacity', 'very');
    const styles = createStyleResolver(h.project, engine.tick(h.project, 0));
    expect(styles.node(h.view().nodes[A.id]).opacity).toBe(1);
  });
});
