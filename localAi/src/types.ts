export type ProviderKind = 'ollama' | 'lmstudio' | 'llamacpp' | 'openai';
export type Capability = boolean | null; // null = the server does not say
export type Override = 'auto' | 'on' | 'off';

export type Reasoning = 'default' | 'off' | 'low' | 'medium' | 'high';

export interface ModelInfo {
  id: string;
  vision: Capability;
  tools: Capability;
  reasoning: Capability;
  /** Context length the server will use by default, when it can be known. */
  defaultContext?: number;
  /** Largest context the model supports. */
  maxContext?: number;
  defaultMaxOutput?: number;
}

export interface ModelOverride {
  contextWindow?: number;
  maxOutput?: number;
  vision?: Override;
  tools?: Override;
  reasoning?: Override;
}

/** Everything that can be given a default, for chats in general, a chat type, a model, or both. */
export interface ChatDefaults {
  model: string; // '' = first model
  webSearch: boolean;
  reasoning: Reasoning;
  systemPrompt: string;
  compressAt: number; // percent of usable context
  keepRecent: number;
  summaryTokens: number; // maximum length of a compression summary
  unloadAfterReply: boolean; // Ollama only: free the model (and its cache) after each reply
  fontSize: 'small' | 'medium' | 'large';
  expandReasoning: boolean;
}

/** More specific rules win: all/all < type/all < all/model < type/model. */
export interface Rule {
  id: string;
  chatType: 'all' | 'stored' | 'temporary';
  model: string; // '*' = every model
  values: Partial<ChatDefaults>;
}

export interface Settings {
  serverUrl: string;
  apiKey: string;
  serverType: 'auto' | 'ollama' | 'openai';
  detected?: ProviderKind;
  models: ModelInfo[];
  overrides: Record<string, ModelOverride>;
  rules: Rule[];
  /** Model used to write summaries; empty = the chat's own model. */
  compressionModel: string;
  searchPrompt: string;
  relayUrl: string;
  relayToken: string;
  searchType: 'none' | 'proxy' | 'searxng';
  searchUrl: string;
  searchToken: string;
}

export interface ToolStep {
  id: string;
  name: string;
  query: string;
  status: 'running' | 'done' | 'error';
  result?: string;
  sources?: { title: string; url: string }[];
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: string[]; // data URLs
  thinking?: string;
  steps?: ToolStep[];
  error?: string;
  notice?: string;
  model?: string;
}

export interface Chat {
  id: string;
  title: string;
  temporary: boolean;
  model: string;
  webSearch: boolean;
  reasoning: Reasoning;
  messages: Message[];
  summary?: string;
  /** Number of leading messages that are represented by `summary`. */
  summarized: number;
  /** Correction factor learned from the server's real token counts. */
  tokenRatio?: number;
  promptTokens?: number;
  createdAt: number;
  updatedAt: number;
}
