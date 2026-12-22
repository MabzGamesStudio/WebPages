import { memo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { copyText } from '../../lib/clipboard';
import { prepareMath } from '../../lib/math';
import type { Message } from '../../types';

/** Some servers leave reasoning inline as <think>…</think>. */
function splitThinking(text: string) {
  const match = text.match(/^\s*<think>([\s\S]*?)(<\/think>|$)/);
  return match ? { thinking: match[1], body: text.slice(match[0].length) } : { thinking: '', body: text };
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [label, setLabel] = useState('Copy');
  const lang = /language-([\w+-]+)/.exec((children as ReactElement<{ className?: string }>)?.props?.className ?? '')?.[1];
  const copy = async () => {
    const ok = await copyText((ref.current?.textContent ?? '').replace(/\n$/, ''));
    setLabel(ok ? 'Copied' : 'Copy failed');
    setTimeout(() => setLabel('Copy'), 1500);
  };
  return (
    <div className="code">
      <div className="code__bar">
        <span>{lang ?? 'code'}</span>
        <button className="code__copy" onClick={copy}>
          {label}
        </button>
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

const remarkPlugins = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]] as never;
const rehypePlugins = [[rehypeKatex, { throwOnError: false, strict: false }]] as never;

export const MessageView = memo(function MessageView({
  message: m,
  expandReasoning,
}: {
  message: Message;
  expandReasoning: boolean;
}) {
  const inline = m.role === 'assistant' ? splitThinking(m.content) : { thinking: '', body: m.content };
  const thinking = (m.thinking ?? '') + inline.thinking;

  return (
    <article className={`message message--${m.role}`}>
      {m.role === 'assistant' && <div className="message__who">{m.model}</div>}
      {m.images?.map((src, i) => <img key={i} className="message__image" src={src} alt={`Attachment ${i + 1}`} />)}
      {thinking.trim() && (
        <details className="message__thinking" open={expandReasoning}>
          <summary>Reasoning</summary>
          <pre>{thinking.trim()}</pre>
        </details>
      )}
      {m.steps?.map((s) => (
        <details key={s.id} className={`message__step message__step--${s.status}`}>
          <summary>
            {s.status === 'running' ? 'Searching' : s.status === 'done' ? 'Searched' : 'Search failed'}{s.via ? ' (Tor)' : ''}: {s.query}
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
            remarkPlugins={remarkPlugins}
            rehypePlugins={rehypePlugins}
            components={{
              pre: CodeBlock,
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
            {prepareMath(inline.body)}
          </Markdown>
        </div>
      )}
      {m.notice && <p className="message__notice">{m.notice}</p>}
      {m.error && <p className="message__error">{m.error}</p>}
    </article>
  );
});
