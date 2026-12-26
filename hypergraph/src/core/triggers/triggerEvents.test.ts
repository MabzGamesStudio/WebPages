import { describe, expect, it } from 'vitest';
import { buttonEventName, createChildEvent, createSystemEvent, createUserEvent, SystemEvents } from './triggerEvents';

describe('trigger events', () => {
  it('names button events after the button', () => {
    expect(buttonEventName('go')).toBe('button:go');
    expect(buttonEventName('go').startsWith(SystemEvents.buttonPrefix)).toBe(true);
  });

  it('user events start a chain at depth 0 and remember what was clicked', () => {
    expect(createUserEvent('click', 'v1', { kind: 'edge', id: 'e1' })).toEqual({
      name: 'click',
      viewId: 'v1',
      depth: 0,
      origin: { kind: 'user', objectKind: 'edge', objectId: 'e1' },
    });
    expect(createUserEvent('click', 'v1').origin).toEqual({ kind: 'user', objectKind: undefined, objectId: undefined });
  });

  it('system events have no origin object', () => {
    expect(createSystemEvent('viewEnter', 'v1')).toEqual({ name: 'viewEnter', viewId: 'v1', depth: 0, origin: { kind: 'system' } });
  });

  it('child events stay in the parent view, go one level deeper and name the emitter', () => {
    const parent = { ...createSystemEvent('a', 'v9'), depth: 4 };
    expect(createChildEvent(parent, 'b', 'adjacent', { kind: 'node', id: 'n1' }, { k: [1] })).toEqual({
      name: 'b',
      viewId: 'v9',
      depth: 5,
      origin: { kind: 'script', objectKind: 'node', objectId: 'n1' },
      scope: 'adjacent',
      payload: { k: [1] },
    });
  });

  it('child events only carry a payload when there is one (null counts)', () => {
    const parent = createSystemEvent('a', 'v1');
    expect('payload' in createChildEvent(parent, 'b', 'global', { kind: 'node', id: 'n' })).toBe(false);
    expect(createChildEvent(parent, 'b', 'global', { kind: 'node', id: 'n' }, null).payload).toBeNull();
  });
});
