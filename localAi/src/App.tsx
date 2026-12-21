import { useEffect, useState } from 'react';
import { ChatView } from './features/chat/ChatView';
import { NewChat } from './features/chat/NewChat';
import { Sidebar } from './components/Sidebar';
import { SettingsPage } from './features/settings/SettingsPage';
import { useStore } from './lib/store';

/*
 * Hash routing (#/, #/chat/<id>, #/settings) works on any static host.
 * To add image or voice generation later, create src/features/<name>/,
 * add a route below and a link in Sidebar.
 */
function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#\/?/, '').split('/');
}

export const go = (path: string) => (location.hash = path);

export function App() {
  const [page, id] = useRoute();
  const { chats, loaded, storageError } = useStore();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [page, id]);
  const chat = page === 'chat' ? chats.find((c) => c.id === id) : undefined;

  return (
    <div className="app">
      <Sidebar activeId={chat?.id} page={page} open={menu} onClose={() => setMenu(false)} />
      <main className="main">
        <button className="menu-button" onClick={() => setMenu(true)}>
          Menu
        </button>
        {storageError && <p className="banner banner--error">{storageError}</p>}
        {page === 'settings' ? (
          <SettingsPage />
        ) : chat ? (
          <ChatView key={chat.id} chat={chat} />
        ) : page === 'chat' && !loaded ? null : (
          <NewChat />
        )}
      </main>
    </div>
  );
}
