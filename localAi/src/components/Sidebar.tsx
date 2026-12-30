import { go } from '../App';
import { deleteAllStored, deleteChat, useStore } from '../lib/store';
import type { Chat } from '../types';

interface Props {
  activeId?: string;
  page: string;
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ activeId, page, open, onClose }: Props) {
  const { chats } = useStore();
  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const stored = sorted.filter((c) => !c.temporary && c.messages.length);
  const temporary = sorted.filter((c) => c.temporary);

  const remove = (c: Chat) => {
    if (!confirm(`Delete "${c.title}"? This cannot be undone.`)) return;
    deleteChat(c.id);
    if (c.id === activeId) go('/');
  };

  const item = (c: Chat) => (
    <li key={c.id} className={`chat-item${c.id === activeId ? ' is-active' : ''}${c.temporary ? ' is-temp' : ''}`}>
      <a href={`#/chat/${c.id}`}>{c.title}</a>
      <button onClick={() => remove(c)} aria-label={`Delete ${c.title}`} title="Delete">
        ×
      </button>
    </li>
  );

  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <aside className={`sidebar${open ? ' is-open' : ''}`}>
        <div className="sidebar__brand">localAi</div>
        <a className="button button--primary" href="#/" onClick={onClose}>
          New chat
        </a>
        <nav className="sidebar__lists">
          {temporary.length > 0 && (
            <section>
              <h2>Temporary (this tab only)</h2>
              <ul>{temporary.map(item)}</ul>
            </section>
          )}
          <section>
            <h2>Stored</h2>
            {stored.length ? <ul>{stored.map(item)}</ul> : <p className="muted">No stored chats yet.</p>}
          </section>
        </nav>
        {stored.length > 0 && (
          <button
            className="button button--danger"
            onClick={() => {
              if (!confirm(`Delete all ${stored.length} stored chats? This cannot be undone.`)) return;
              deleteAllStored();
              go('/');
            }}
          >
            Delete all stored chats
          </button>
        )}
        <a className={`button${page === 'settings' ? ' is-active' : ''}`} href="#/settings">
          Settings
        </a>
        <button type="button" className="button safe-space-trigger" data-safe-space-open title="Safe screen space">
          Safe space
        </button>
      </aside>
    </>
  );
}
