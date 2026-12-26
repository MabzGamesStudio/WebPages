import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_NOTIFICATIONS, notify, useNotificationStore } from './notificationStore';

const texts = () => useNotificationStore.getState().notifications.map((n) => [n.kind, n.text]);

beforeEach(() => useNotificationStore.getState().clear());

describe('notificationStore', () => {
  it('pushes messages in order and returns each id', () => {
    const a = useNotificationStore.getState().push('info', 'first');
    const b = useNotificationStore.getState().push('error', 'second');
    expect(b).toBeGreaterThan(a);
    expect(texts()).toEqual([['info', 'first'], ['error', 'second']]);
  });

  it('dismisses one message by id and ignores an unknown id', () => {
    const a = useNotificationStore.getState().push('info', 'a');
    useNotificationStore.getState().push('info', 'b');
    useNotificationStore.getState().dismiss(a);
    useNotificationStore.getState().dismiss(9999);
    expect(texts()).toEqual([['info', 'b']]);
  });

  it('shows at most MAX_NOTIFICATIONS, dropping the oldest', () => {
    expect(MAX_NOTIFICATIONS).toBe(5);
    for (let i = 1; i <= MAX_NOTIFICATIONS + 2; i += 1) useNotificationStore.getState().push('info', `m${i}`);
    expect(texts().map(([, text]) => text)).toEqual(['m3', 'm4', 'm5', 'm6', 'm7']);
  });

  it('has shorthands for each kind', () => {
    notify.info('i');
    notify.success('s');
    notify.error('e');
    expect(texts()).toEqual([['info', 'i'], ['success', 's'], ['error', 'e']]);
  });

  it('clear removes everything', () => {
    notify.info('x');
    useNotificationStore.getState().clear();
    expect(texts()).toEqual([]);
  });
});
