export type ProviderId = 'gemini' | 'openai' | 'anthropic';

export interface ModelDefinition {
  id: string;
  name: string;
  provider: ProviderId;
  description: string;
  supportsTools: boolean;
}

export const CONFIGURED_GEMINI_MODELS: ModelDefinition[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'gemini',
    description: 'Fast, balanced model for everyday chat, tools, and synthesis',
    supportsTools: true,
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    provider: 'gemini',
    description: 'High-intelligence reasoning for coding, analysis, and complex workflows',
    supportsTools: true,
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    provider: 'gemini',
    description: 'Maximum reasoning depth for architecture, debugging, and research',
    supportsTools: true,
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    provider: 'gemini',
    description: 'Ultra-low latency lightweight model',
    supportsTools: true,
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'gemini',
    description: 'Previous-gen pro reasoning model (if enabled on your API key)',
    supportsTools: true,
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'gemini',
    description: 'Previous-gen fast multimodal model (if enabled on your API key)',
    supportsTools: true,
  },
];

export const CONFIGURED_OPENAI_MODELS: ModelDefinition[] = [
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    provider: 'openai',
    description: 'Flagship multimodal OpenAI model for general tasks and tool calling',
    supportsTools: true,
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    provider: 'openai',
    description: 'Fast, cost-efficient OpenAI model',
    supportsTools: true,
  },
  {
    id: 'gpt-4.1',
    name: 'GPT-4.1',
    provider: 'openai',
    description: 'High-precision coding and instruction following',
    supportsTools: true,
  },
  {
    id: 'gpt-4.1-mini',
    name: 'GPT-4.1 Mini',
    provider: 'openai',
    description: 'Balanced speed and reasoning',
    supportsTools: true,
  },
  {
    id: 'o3-mini',
    name: 'o3-mini',
    provider: 'openai',
    description: 'Compact reasoning model for STEM and logic',
    supportsTools: true,
  },
];

export const CONFIGURED_ANTHROPIC_MODELS: ModelDefinition[] = [
  {
    id: 'claude-sonnet-4-20250514',
    name: 'Claude Sonnet 4',
    provider: 'anthropic',
    description: 'Balanced Anthropic flagship for coding, analysis, and tool use',
    supportsTools: true,
  },
  {
    id: 'claude-3-7-sonnet-20250219',
    name: 'Claude 3.7 Sonnet',
    provider: 'anthropic',
    description: 'Hybrid reasoning and deep technical synthesis',
    supportsTools: true,
  },
  {
    id: 'claude-3-5-haiku-20241022',
    name: 'Claude 3.5 Haiku',
    provider: 'anthropic',
    description: 'Fast, low-cost Claude model for everyday tasks',
    supportsTools: true,
  },
];

export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

export const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export function getDefaultModelsForProvider(provider: ProviderId): ModelDefinition[] {
  if (provider === 'gemini') return CONFIGURED_GEMINI_MODELS;
  if (provider === 'openai') return CONFIGURED_OPENAI_MODELS;
  return CONFIGURED_ANTHROPIC_MODELS;
}
