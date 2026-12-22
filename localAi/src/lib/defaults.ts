import type { ChatDefaults, Chat, CompressionMark, Reasoning, Rule, SearchMode, Settings } from '../types';

export const BASE_DEFAULTS: ChatDefaults = {
  model: '',
  webSearch: 'off',
  reasoning: 'default',
  systemPrompt: '',
  compressAt: 75,
  keepRecent: 6,
  summaryTokens: 300,
  unloadAfterReply: false,
  fontSize: 'medium',
  expandReasoning: false,
};

const rank = (r: Rule) => (r.model !== '*' ? 2 : 0) + (r.chatType !== 'all' ? 1 : 0);

/** The settings that apply to a chat of this type using this model. Pass '' for the model to ignore model rules. */
export function resolveDefaults(s: Settings, temporary: boolean, model: string): ChatDefaults {
  const type = temporary ? 'temporary' : 'stored';
  return s.rules
    .filter((r) => (r.chatType === 'all' || r.chatType === type) && (r.model === '*' || r.model === model))
    .sort((a, b) => rank(a) - rank(b))
    .reduce<ChatDefaults>((acc, r) => ({ ...acc, ...r.values }), { ...BASE_DEFAULTS });
}

/** Older versions stored web search as true/false. */
export const toMode = (v: unknown): SearchMode => (v === true ? 'on' : v === 'on' || v === 'tor' ? v : 'off');

export const marksOf = (chat: Chat): CompressionMark[] =>
  chat.marks ?? (chat.summary ? [{ at: chat.summarized, summary: chat.summary }] : []);

export const effective = (s: Settings, chat: Pick<Chat, 'temporary' | 'model'>) =>
  resolveDefaults(s, chat.temporary, chat.model);

export interface ReasoningChoice {
  value: Reasoning;
  label: string;
}

/** What the reasoning dropdown offers. Ollama models other than gpt-oss only have on/off. */
export function reasoningChoices(s: Settings, modelId: string): ReasoningChoice[] {
  const levels: ReasoningChoice[] = [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
  ];
  const def: ReasoningChoice = { value: 'default', label: 'Reasoning: model default' };
  if (!modelId) return [def, { value: 'off', label: 'Off' }, ...levels];
  if (s.detected === 'ollama') {
    if (/^gpt-oss/i.test(modelId)) return [def, ...levels]; // cannot be turned off
    return [def, { value: 'off', label: 'Off' }, { value: 'medium', label: 'On' }];
  }
  return [def, { value: 'off', label: 'Off' }, ...levels];
}

export const REASONING_LABEL = (c: ReasoningChoice) => (c.value === 'default' ? 'Model default' : c.label);

export function setRule(
  rules: Rule[],
  chatType: Rule['chatType'],
  model: string,
  patch: Partial<Record<keyof ChatDefaults, unknown>>,
): Rule[] {
  const existing = rules.find((r) => r.chatType === chatType && r.model === model);
  const values: Record<string, unknown> = { ...(existing?.values ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete values[k];
    else values[k] = v;
  }
  const rest = rules.filter((r) => r !== existing);
  if (!Object.keys(values).length) return rest;
  return [...rest, { id: existing?.id ?? `${chatType}:${model}`, chatType, model, values }];
}

/** The values a scope would inherit if it had no settings of its own. */
export function inheritedDefaults(s: Settings, chatType: Rule['chatType'], model: string): ChatDefaults {
  const own = rank({ chatType, model } as Rule);
  return s.rules
    .filter(
      (r) =>
        rank(r) < own &&
        (r.chatType === 'all' || r.chatType === chatType) &&
        (r.model === '*' || r.model === model),
    )
    .sort((a, b) => rank(a) - rank(b))
    .reduce<ChatDefaults>((acc, r) => ({ ...acc, ...r.values }), { ...BASE_DEFAULTS });
}
