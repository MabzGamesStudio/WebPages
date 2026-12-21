import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chatTokens, limitsFor } from '../../lib/context';
import { compressNow, retry, send, stop } from '../../lib/generate';
import { searchConfigured } from '../../lib/search';
import { patchChat, persist, useStore } from '../../lib/store';
import type { Chat } from '../../types';
import { Composer } from './Composer';
import { MessageView } from './MessageView';

export function ChatView({ chat }: { chat: Chat }) {
  const { settings, busy } = useStore();
  const [note, setNote] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const limits = limitsFor(settings, chat.model);
  const known = settings.models.some((m) => m.id === chat.model);
  const here = busy?.chatId === chat.id;
  const used = chatTokens(chat, settings);
  const percent = Math.min(100, Math.round((used / limits.contextWindow) * 100));
  const searchReady = searchConfigured(settings);
  const last = chat.messages[chat.messages.length - 1];

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);
  useEffect(() => setNote(''), [chat.messages.length]);

  const change = (patch: Partial<Chat>) => {
    patchChat(chat.id, () => patch);
    persist(chat.id);
  };

  return (
    <div className={`chat${chat.temporary ? ' chat--temp' : ''}`}>
      <header className="chat__header">
        <span className="badge">{chat.temporary ? 'Temporary' : 'Stored'}</span>
        <select
          aria-label="Model"
          value={chat.model}
          disabled={here}
          onChange={(e) => change({ model: e.target.value, tokenRatio: undefined })}
        >
          {!known && <option value={chat.model}>{chat.model || 'No model'} (not available)</option>}
          {settings.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
            </option>
          ))}
        </select>
        {limits.tools && (
          <label className="toggle" title={searchReady ? '' : 'Set up web search in Settings first'}>
            <input
              type="checkbox"
              checked={chat.webSearch && searchReady}
              disabled={!searchReady || here}
              onChange={(e) => change({ webSearch: e.target.checked })}
            />
            Web search
          </label>
        )}
        {limits.tools && !searchReady && <a href="#/settings">Set up search</a>}
        <span className="spacer" />
        <div className="meter" title={`Estimated ${used} of ${limits.contextWindow} tokens (${limits.contextSource})`}>
          <span>
            ~{used.toLocaleString()} / {limits.contextWindow.toLocaleString()}
          </span>
          <progress max={100} value={percent} aria-label="Context used" />
        </div>
        <button
          className="button"
          disabled={!!busy || chat.messages.length - chat.summarized < 3}
          onClick={async () => setNote(await compressNow(chat.id))}
        >
          Compress
        </button>
      </header>

      <div
        className="chat__messages"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="column">
          {!chat.messages.length && (
            <p className="muted chat__empty">
              {chat.temporary ? 'This conversation will not be saved.' : 'This conversation is saved in this browser.'}
            </p>
          )}
          {chat.messages.map((m, i) => (
            <div key={m.id}>
              {i === chat.summarized && chat.summary && (
                <details className="summary">
                  <summary>Messages above were compressed into a summary for the model</summary>
                  <p>{chat.summary}</p>
                </details>
              )}
              <MessageView message={m} />
            </div>
          ))}
          {!busy && last && (
            <button className="link" onClick={() => retry(chat.id)} disabled={!known}>
              {last.role === 'user' ? 'Get a reply' : 'Regenerate reply'}
            </button>
          )}
        </div>
      </div>

      <div className="column">
        <p className="status" role="status">
          {here ? busy.status : busy ? 'Another chat is still generating.' : note}
        </p>
        <Composer
          vision={limits.vision}
          busy={!!busy}
          generatingHere={here}
          disabled={!known}
          onSend={(t, i) => {
            stick.current = true;
            send(chat.id, t, i);
          }}
          onStop={stop}
        />
      </div>
    </div>
  );
}
