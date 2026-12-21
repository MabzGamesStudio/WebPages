export type ProviderKind = 'ollama' | 'lmstudio' | 'llamacpp' | 'openai';
export type Capability = boolean | null; // null = the server does not say
export type Override = 'auto' | 'on' | 'off';

export interface ModelInfo {
  id: string;
  vision: Capability;
  tools: Capability;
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
}

export interface Settings {
  serverUrl: string;
  apiKey: string;
  serverType: 'auto' | 'ollama' | 'openai';
  detected?: ProviderKind;
  models: ModelInfo[];
  defaultModel: string;
  overrides: Record<string, ModelOverride>;
  systemPrompt: string;
  /** Compress when the prompt passes this percentage of the usable context. */
  compressAt: number;
  keepRecent: number;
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
  webSearch: boolean; // always starts off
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
