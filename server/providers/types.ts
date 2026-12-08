import type { ModelDefinition, ProviderId } from '../config/models.ts';
import type { TokenSource } from '../services/metering.ts';

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CitationItem {
  id: string;
  type: 'web' | 'document' | 'gmail';
  title: string;
  source: string; // URL for web, page/section for document, sender/date for gmail
}

export interface ToolExecutionContext {
  searchWeb: (query: string) => Promise<{ text: string; citations: CitationItem[] }>;
  searchKnowledgeBase: (query: string) => Promise<{ text: string; citations: CitationItem[] }>;
  searchGmail: (query: string) => Promise<{ text: string; citations: CitationItem[] }>;
}

export interface EnabledToolsConfig {
  allowWebSearch: boolean;
  allowKnowledgeBase: boolean;
  allowGmail: boolean;
}

export interface ProviderRoundUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
}

export interface StreamChatParams {
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: ChatHistoryMessage[];
  enabledTools: EnabledToolsConfig;
  toolContext: ToolExecutionContext;
  maxOutputTokens?: number;
  requestTimeoutMs?: number;
  onDelta: (text: string) => void;
  onStatus: (status: string) => void;
  onToolUsed: (toolLabel: string) => void;
  onCitations: (citations: CitationItem[]) => void;
  onRoundUsage?: (usage: ProviderRoundUsage) => void;
  abortSignal?: AbortSignal;
}

export interface StreamChatResult {
  fullText: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  tokenSource: TokenSource;
  toolsUsed: string[];
  citations: CitationItem[];
}

export interface SummarizeHistoryResult {
  summary: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface LLMProviderAdapter {
  provider: ProviderId;
  validateKey(apiKey: string): Promise<{ valid: boolean; error?: string; models: ModelDefinition[] }>;
  listModels(apiKey: string): Promise<ModelDefinition[]>;
  streamChat(params: StreamChatParams): Promise<StreamChatResult>;
  summarizeHistory(
    apiKey: string,
    model: string,
    priorSummary: string,
    messages: ChatHistoryMessage[]
  ): Promise<SummarizeHistoryResult>;
}
