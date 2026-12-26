import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chatTokens, limitsFor } from '../../lib/context';
import { effective, marksOf, reasoningChoices, resolveDefaults } from '../../lib/defaults';
import { compressNow, retry, send, stop } from '../../lib/generate';
import { log } from '../../lib/log';
import { toDataUrl } from '../../lib/images';
import { searchConfigured, torAvailable } from '../../lib/search';
import { patchChat, persist, useStore } from '../../lib/store';
import type { Chat, Reasoning, SearchMode } from '../../types';
import { Composer } from './Composer';
import { MessageView } from './MessageView';

const MAX_IMAGES = 4;
const NEAR_BOTTOM = 24;

export function ChatView({ chat }: { chat: Chat }) {
  const { settings, busy } = useStore();
  const [note, setNote] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastInput = useRef(0);
  const stepUntil = useRef(0); // an arrow scroll is in progress
  const stepGoal = useRef<number | null>(null); // where that scroll is heading
  const spacer = useRef<HTMLDivElement>(null);
  const ourTop = useRef(0); // where we last scrolled to ourselves
  const limits = limitsFor(settings, chat.model);
  const d = effective(settings, chat);
  const known = settings.models.some((m) => m.id === chat.model);
  const here = busy?.chatId === chat.id;
  const used = chatTokens(chat, settings);
  const percent = Math.min(100, Math.round((used / limits.contextWindow) * 100));
  const searchReady = searchConfigured(settings);
  const torReady = torAvailable(settings);
  const searchValue: SearchMode =
    (chat.webSearch === 'on' && searchReady) || (chat.webSearch === 'tor' && torReady) ? chat.webSearch : 'off';
  const marks = marksOf(chat);
  const last = chat.messages[chat.messages.length - 1];
  const choices = reasoningChoices(settings, chat.model);
  const attached = limits.vision ? images : [];

  // Follow new text only while the reader is at the bottom and not touching the list.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current && Date.now() - lastInput.current > 200) {
      el.scrollTop = el.scrollHeight;
      ourTop.current = el.scrollTop;
    }
  }, [chat.messages, busy?.status]);
  useEffect(() => setNote(''), [chat.messages.length]);

  const userIntent = (up: boolean) => {
    stepGoal.current = null;
    lastInput.current = Date.now();
    if (up) {
      stick.current = false;
      setAway(true);
    }
  };
  const jump = () => {
    const el = scroller.current;
    if (!el) return;
    stepGoal.current = null;
    stick.current = true;
    setAway(false);
    clearSpacer();
    el.scrollTop = el.scrollHeight;
    ourTop.current = el.scrollTop;
  };

  /**
   * Moves to your previous or next message and puts it flush with the top of the chat area,
   * so you see what you asked and the start of the reply.
   */
  const step = (dir: -1 | 1) => {
    const el = scroller.current;
    const pad = spacer.current;
    if (!el || !pad) return;
    lastInput.current = Date.now();
    const top = el.getBoundingClientRect().top;
    const items = Array.from(el.querySelectorAll<HTMLElement>('[data-msg="user"]'));
    // Count from where the last press is heading, not where the animation has got to, so fast presses add up.
    const from = stepGoal.current ?? el.scrollTop;
    const offset = (n: HTMLElement) => n.getBoundingClientRect().top - top + el.scrollTop - from;
    const target = dir < 0 ? [...items].reverse().find((n) => offset(n) < -2) : items.find((n) => offset(n) > 2);
    if (!target && dir > 0) return jump();
    stick.current = false;
    setAway(true);
    stepUntil.current = Date.now() + 1000;
    const goal = target ? from + offset(target) : 0;
    stepGoal.current = goal;
    // The last messages may be too short to reach the top, so add just enough room below them.
    const content = el.scrollHeight - pad.offsetHeight;
    pad.style.height = `${Math.max(0, Math.ceil(Math.max(goal, el.scrollTop) + el.clientHeight - content))}px`;
    el.scrollTo({ top: goal, behavior: 'smooth' });
  };
  const clearSpacer = () => {
    if (spacer.current) spacer.current.style.height = '0px';
  };

  const change = (patch: Partial<Chat>) => {
    patchChat(chat.id, () => patch);
    persist(chat.id);
  };

  const pickModel = (model: string) => {
    const fresh = resolveDefaults(settings, chat.temporary, model);
    const valid = reasoningChoices(settings, model).some((c) => c.value === chat.reasoning);
    change(
      chat.messages.length
        ? { model, tokenRatio: undefined, reasoning: valid ? chat.reasoning : 'default' }
        : { model, tokenRatio: undefined, reasoning: fresh.reasoning, webSearch: fresh.webSearch },
    );
  };

  const addFiles = async (files: Iterable<File>) => {
    if (!limits.vision) return;
    setProblem('');
    for (const file of Array.from(files).filter((f) => f.type.startsWith('image/'))) {
      try {
        const url = await toDataUrl(file);
        setImages((list) => (list.length < MAX_IMAGES ? [...list, url] : list));
      } catch (e) {
        log('error', `Could not read image ${file.name}`, e);
        setProblem(`Could not read ${file.name}. Try a JPEG or PNG.`);
      }
    }
  };

  return (
    <div className={`chat chat--${d.fontSize}${chat.temporary ? ' chat--temp' : ''}`}>
      <header className="chat__header">
        <div className="chat__controls">
          <select aria-label="Model" value={chat.model} disabled={here} onChange={(e) => pickModel(e.target.value)}>
            {!known && <option value={chat.model}>{chat.model || 'No model'} (not available)</option>}
            {settings.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </select>
          {limits.tools && (
            <select
              aria-label="Web search"
              value={searchValue}
              disabled={(!searchReady && !torReady) || here}
              title={searchReady || torReady ? '' : 'Set up web search in Settings first'}
              onChange={(e) => change({ webSearch: e.target.value as SearchMode })}
            >
              <option value="off">Web search: off</option>
              {searchReady && <option value="on">Web search: on</option>}
              {torReady && <option value="tor">Web search: Tor on</option>}
            </select>
          )}
          {limits.reasoning && (
            <select
              aria-label="Reasoning"
              value={choices.some((c) => c.value === chat.reasoning) ? chat.reasoning : 'default'}
              disabled={here}
              onChange={(e) => change({ reasoning: e.target.value as Reasoning })}
            >
              {choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value === 'default' || c.value === 'off' ? `Reasoning: ${c.value === 'off' ? 'off' : 'default'}` : `Reasoning: ${c.label.toLowerCase()}`}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="chat__meterrow">
          <div className="meter" title={`Estimated ${used} of ${limits.contextWindow} tokens (${limits.contextSource})`}>
            <progress max={100} value={percent} aria-label="Context used" />
            <span>
              ~{used.toLocaleString()} / {limits.contextWindow.toLocaleString()} tokens
            </span>
          </div>
          <button
            className="button"
            disabled={!!busy || chat.messages.length - chat.summarized < 3}
            onClick={async () => setNote(await compressNow(chat.id))}
          >
            Compress
          </button>
        </div>
      </header>

      <div
        className="chat__messages"
        ref={scroller}
        onWheel={(e) => userIntent(e.deltaY < 0)}
        onTouchStart={() => userIntent(false)}
        onTouchMove={() => userIntent(false)}
        onKeyDown={(e) => ['ArrowUp', 'PageUp', 'Home'].includes(e.key) && userIntent(true)}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (stepGoal.current !== null && Math.abs(el.scrollTop - stepGoal.current) < 2) stepGoal.current = null;
          const extra = spacer.current?.offsetHeight ?? 0;
          if (extra) {
            // Extra room from the arrows: drop it once you are back above the real end.
            const above = el.scrollHeight - extra - el.scrollTop - el.clientHeight;
            if (Date.now() < stepUntil.current || above < NEAR_BOTTOM) return;
            clearSpacer();
          }
          // New text can make the page grow before this event arrives. Only a move upwards is the reader.
          if (stick.current && el.scrollTop >= ourTop.current - 2) {
            ourTop.current = Math.max(ourTop.current, el.scrollTop);
            return;
          }
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
          stick.current = atBottom;
          if (atBottom) ourTop.current = el.scrollTop;
          setAway(!atBottom);
        }}
        tabIndex={-1}
      >
        <div className="column">
          {!chat.messages.length && (
            <p className="muted chat__empty">
              {chat.temporary ? 'This conversation will not be saved.' : 'This conversation is saved in this browser.'}
            </p>
          )}
          {chat.messages.map((m, i) => (
            <div key={m.id} data-msg={m.role}>
              {marks
                .filter((k) => k.at === i)
                .map((k, n) => (
                  <details key={n} className="summary">
                    <summary>
                      <span>Compressed here{k.basic ? ' (basic trim)' : ''}: earlier messages are sent to the model as a summary</span>
                    </summary>
                    <p>{k.summary}</p>
                  </details>
                ))}
              <MessageView message={m} expandReasoning={d.expandReasoning} />
            </div>
          ))}
          {here && (
            <p className="status status--live" role="status">
              {busy.status}
            </p>
          )}
          {!busy && last && (
            <button className="link" onClick={() => retry(chat.id)} disabled={!known}>
              {last.role === 'user' ? 'Get a reply' : 'Regenerate reply'}
            </button>
          )}
        </div>
        <div ref={spacer} aria-hidden />
      </div>

      <div className="column composer-wrap">
        {away && here && (
          <button className="button latest" onClick={jump}>
            Jump to latest
          </button>
        )}
        {!here && (busy || note) && (
          <p className="status" role="status">
            {busy ? 'Another chat is still generating.' : note}
          </p>
        )}
        <Composer
          images={attached}
          canAttach={limits.vision}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          problem={problem}
          busy={!!busy}
          generatingHere={here}
          disabled={!known}
          onFiles={(f) => void addFiles(f)}
          onRemoveImage={(i) => setImages(images.filter((_, j) => j !== i))}
          onSend={(t) => {
            stick.current = true;
            setAway(false);
            clearSpacer();
            send(chat.id, t, attached);
            setImages([]);
          }}
          onStop={stop}
        />
      </div>
    </div>
  );
}
