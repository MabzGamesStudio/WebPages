import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Message } from '../../types';

/** Some servers leave reasoning inline as <think>…</think>. */
function splitThinking(text: string) {
  const match = text.match(/^\s*<think>([\s\S]*?)(<\/think>|$)/);
  return match ? { thinking: match[1], body: text.slice(match[0].length) } : { thinking: '', body: text };
}

export const MessageView = memo(function MessageView({ message: m }: { message: Message }) {
  const inline = m.role === 'assistant' ? splitThinking(m.content) : { thinking: '', body: m.content };
  const thinking = (m.thinking ?? '') + inline.thinking;

  return (
    <article className={`message message--${m.role}`}>
      {m.role === 'assistant' && <div className="message__who">{m.model}</div>}
      {m.images?.map((src, i) => <img key={i} className="message__image" src={src} alt={`Attachment ${i + 1}`} />)}
      {thinking.trim() && (
        <details className="message__thinking">
          <summary>Reasoning</summary>
          <pre>{thinking.trim()}</pre>
        </details>
      )}
      {m.steps?.map((s) => (
        <details key={s.id} className={`message__step message__step--${s.status}`}>
          <summary>
            {s.status === 'running' ? 'Searching' : s.status === 'done' ? 'Searched' : 'Search failed'}: {s.query}
          </summary>
          {s.result && <p>{s.result}</p>}
          <ul>
            {s.sources?.map((src, i) => (
              <li key={i}>
                <a href={src.url} target="_blank" rel="noreferrer noopener">
                  {src.title}
                </a>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {m.role === 'user' ? (
        <div className="message__body message__body--plain">{m.content}</div>
      ) : (
        <div className="message__body">
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href, children }) => (
                <a href={href} target="_blank" rel="noreferrer noopener">
                  {children}
                </a>
              ),
              // Never auto-load remote images: a prompt-injected reply could leak data through the URL.
              img: ({ src, alt }) => (
                <a href={String(src)} target="_blank" rel="noreferrer noopener">
                  [image: {alt || String(src)}]
                </a>
              ),
            }}
          >
            {inline.body}
          </Markdown>
        </div>
      )}
      {m.notice && <p className="message__notice">{m.notice}</p>}
      {m.error && <p className="message__error">{m.error}</p>}
    </article>
  );
});
