import { useEffect } from 'react';
import { useNotificationStore, type Notification } from '../../store/notificationStore';

/** How long a message stays: errors twice as long as the rest, and each one can be closed sooner. */
const LIFETIME_MS = { info: 4000, success: 3000, error: 8000 } as const;

function Toast({ notification }: { notification: Notification }) {
  const dismiss = useNotificationStore((s) => s.dismiss);
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(notification.id), LIFETIME_MS[notification.kind]);
    return () => window.clearTimeout(timer);
  }, [notification.id, notification.kind, dismiss]);

  return (
    <li className={`hg-toast hg-toast--${notification.kind}`} role={notification.kind === 'error' ? 'alert' : 'status'}>
      <span className="hg-toast__text">{notification.text}</span>
      <button type="button" className="hg-toast__close" aria-label="Dismiss" onClick={() => dismiss(notification.id)}>×</button>
    </li>
  );
}

/** Short messages from app actions ("Saved", "Could not open…"), bottom center, fading on their own. */
export function ToastList() {
  const notifications = useNotificationStore((s) => s.notifications);
  if (notifications.length === 0) return null;
  return (
    <ul className="hg-toasts" aria-live="polite">
      {notifications.map((n) => <Toast key={n.id} notification={n} />)}
    </ul>
  );
}
