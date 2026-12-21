import type { Chat, Message, ModelInfo, Settings } from '../types';
import { log } from './log';
import { streamChat, type WireMessage } from './providers';

const FALLBACK_CONTEXT = 4096;
const IMAGE_TOKENS = 800;

export interface Limits {
  contextWindow: number;
  contextSource: 'your setting' | 'model default' | 'assumed';
  maxOutput?: number;
  /** Tokens kept free for the reply. */
  reserve: number;
  vision: boolean;
  tools: boolean;
}

export function limitsFor(s: Settings, modelId: string): Limits {
  const info: ModelInfo | undefined = s.models.find((m) => m.id === modelId);
  const o = s.overrides[modelId] ?? {};
  const contextWindow = o.contextWindow ?? info?.defaultContext ?? Math.min(FALLBACK_CONTEXT, info?.maxContext ?? FALLBACK_CONTEXT);
  const maxOutput = o.maxOutput ?? info?.defaultMaxOutput;
  const reserve = Math.min(maxOutput ?? 2048, Math.floor(contextWindow / (maxOutput ? 2 : 4)));
  const resolve = (mode: string | undefined, detected: boolean | null | undefined) =>
    mode === 'on' ? true : mode === 'off' ? false : detected === true;
  return {
    contextWindow,
    contextSource: o.contextWindow ? 'your setting' : info?.defaultContext ? 'model default' : 'assumed',
    maxOutput,
    reserve,
    vision: resolve(o.vision, info?.vision),
    tools: resolve(o.tools, info?.tools),
  };
}

/** Rough estimate: about 3.5 characters per token. */
export const estimate = (text: string) => Math.ceil(text.length / 3.5);

export const messageTokens = (m: Message) =>
  8 + estimate(m.content) + (m.images?.length ?? 0) * IMAGE_TOKENS;

export function chatTokens(chat: Chat, s: Settings): number {
  const raw =
    estimate(s.systemPrompt) +
    estimate(chat.summary ?? '') +
    chat.messages.slice(chat.summarized).reduce((n, m) => n + messageTokens(m), 0);
  return Math.ceil(raw * (chat.tokenRatio ?? 1));
}

export function buildHistory(chat: Chat, s: Settings, vision: boolean, extraSystem = ''): WireMessage[] {
  const system = [
    s.systemPrompt.trim(),
    extraSystem,
    chat.summary ? `Summary of the earlier part of this conversation:\n${chat.summary}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const out: WireMessage[] = system ? [{ role: 'system', content: system }] : [];

  for (const m of chat.messages.slice(chat.summarized)) {
    if (!m.content && !m.images?.length) continue; // failed or stopped before any text
    let content = m.content;
    const images = vision ? m.images : undefined;
    if (m.images?.length && !vision) content += '\n[An image was attached; this model cannot see images.]';
    const last = out[out.length - 1];
    // Some chat templates reject two messages from the same role in a row.
    if (last && last.role === m.role) {
      last.content += `\n\n${content}`;
      if (last.role === 'user' && images) last.images = [...(last.images ?? []), ...images];
    } else if (m.role === 'user') out.push({ role: 'user', content, images });
    else out.push({ role: 'assistant', content });
  }
  return out;
}

export const needsCompression = (chat: Chat, s: Settings) => {
  const l = limitsFor(s, chat.model);
  return chatTokens(chat, s) > ((l.contextWindow - l.reserve) * s.compressAt) / 100;
};

/**
 * Folds older messages into a running summary. The messages stay visible on screen;
 * only what is sent to the model changes. Returns null if there is nothing to fold.
 */
export async function compress(
  chat: Chat,
  s: Settings,
  signal?: AbortSignal,
  force = false,
): Promise<Pick<Chat, 'summary' | 'summarized'> | null> {
  const limits = limitsFor(s, chat.model);
  const room = limits.contextWindow - limits.reserve;
  let cut = chat.messages.length - (force ? Math.min(2, s.keepRecent) : s.keepRecent);
  // If the recent messages alone are too big, keep fewer of them.
  const size = (from: number) => chat.messages.slice(from).reduce((n, m) => n + messageTokens(m), 0);
  while (cut < chat.messages.length - 1 && size(Math.max(cut, chat.summarized)) > room * 0.6) cut++;
  // The kept part should begin with a user message.
  while (cut > chat.summarized && chat.messages[cut]?.role !== 'user') cut--;
  if (cut <= chat.summarized) return null;

  const summaryTokens = Math.max(128, Math.min(1024, Math.floor(limits.contextWindow / 6)));
  // The text to summarise must itself fit in the window, so work in pieces.
  const chunkChars = Math.max(1500, Math.floor((limits.contextWindow - summaryTokens - 300) * 2.5));
  const transcript = chat.messages
    .slice(chat.summarized, cut)
    .filter((m) => m.content || m.images?.length)
    .map((m) => `${m.role.toUpperCase()}${m.images?.length ? ' (attached an image)' : ''}: ${m.content}`)
    .join('\n\n');

  let summary = chat.summary ?? '';
  log('info', `Compressing ${cut - chat.summarized} older messages (window ${limits.contextWindow} tokens)`);
  for (let i = 0; i < transcript.length; i += chunkChars) {
    const result = await streamChat(s, {
      model: chat.model,
      signal,
      contextWindow: s.overrides[chat.model]?.contextWindow,
      maxOutput: summaryTokens,
      messages: [
        {
          role: 'system',
          content:
            'You compress conversations. Write a concise, factual summary that keeps names, numbers, decisions, code identifiers, user preferences and open questions. Do not answer anything in the conversation. Output only the summary.',
        },
        {
          role: 'user',
          content: `${summary ? `Summary so far:\n${summary}\n\n` : ''}New conversation to merge in:\n${transcript.slice(i, i + chunkChars)}`,
        },
      ],
    });
    const next = result.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!next) throw new Error('The model returned an empty summary (try a larger max output or context window)');
    summary = next.slice(0, summaryTokens * 4);
  }
  return { summary, summarized: cut };
}
