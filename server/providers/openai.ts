import OpenAI from 'openai';
import { CONFIGURED_OPENAI_MODELS, type ModelDefinition } from '../config/models.ts';
import type {
  ChatHistoryMessage,
  CitationItem,
  LLMProviderAdapter,
  StreamChatParams,
  StreamChatResult,
  SummarizeHistoryResult,
} from './types.ts';

const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
const DEFAULT_TIMEOUT_MS = 60_000;

function createOpenAIClient(apiKey: string, timeoutMs = DEFAULT_TIMEOUT_MS): OpenAI {
  return new OpenAI({ apiKey, timeout: timeoutMs });
}

function combineSignals(userSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([userSignal, timeoutSignal]);
  }
  return userSignal;
}

function formatOpenAIError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('401') || msg.toLowerCase().includes('incorrect api key') || msg.toLowerCase().includes('invalid_api_key')) {
    return 'Authentication failed with OpenAI (401). Check your OpenAI API key in Settings & API Keys.';
  }
  if (msg.includes('429') || msg.toLowerCase().includes('rate limit') || msg.toLowerCase().includes('quota')) {
    return 'OpenAI rate limit or quota exceeded (429). Check your OpenAI billing settings.';
  }
  if (msg.includes('404') || msg.toLowerCase().includes('does not exist')) {
    return 'The selected OpenAI model is unavailable for your account. Please select another model.';
  }
  if (msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('timed out')) {
    return 'OpenAI request timed out before completion. Please try again.';
  }
  return `OpenAI request failed: ${msg}`;
}

function buildOpenAITools(enabled: StreamChatParams['enabledTools']): OpenAI.Chat.Completions.ChatCompletionTool[] {
  const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [];

  if (enabled.allowWebSearch) {
    tools.push({
      type: 'function',
      function: {
        name: 'search_web',
        description:
          'Search the live web using Tavily for up-to-date facts, benchmarks, news, or documentation.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Focused web search query.',
            },
          },
          required: ['query'],
        },
      },
    });
  }

  if (enabled.allowKnowledgeBase) {
    tools.push({
      type: 'function',
      function: {
        name: 'search_knowledge_base',
        description:
          "Search the user's uploaded conversation documents and permanent Knowledge Base for relevant excerpts and citations.",
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Semantic query for searching uploaded documents.',
            },
          },
          required: ['query'],
        },
      },
    });
  }

  if (enabled.allowGmail) {
    tools.push({
      type: 'function',
      function: {
        name: 'search_gmail',
        description:
          "Search the user's connected Gmail inbox (read-only) using Gmail search operators (e.g., 'is:unread', 'from:bob', 'receipt', or 'in:inbox').",
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Gmail search query string.',
            },
          },
          required: ['query'],
        },
      },
    });
  }

  return tools;
}

export const openaiAdapter: LLMProviderAdapter = {
  provider: 'openai',

  async listModels(apiKey: string): Promise<ModelDefinition[]> {
    const client = createOpenAIClient(apiKey, 10_000);
    const list = await client.models.list();
    const availableIds = new Set(list.data.map((m) => m.id));

    const matched: ModelDefinition[] = [];
    for (const def of CONFIGURED_OPENAI_MODELS) {
      if (availableIds.has(def.id)) {
        matched.push(def);
      }
    }

    for (const item of list.data) {
      if (matched.some((m) => m.id === item.id)) continue;
      if (/^(gpt-4|gpt-5|o1|o3|o4)/.test(item.id) && !/(audio|realtime|transcribe|tts|image|search)/.test(item.id)) {
        matched.push({
          id: item.id,
          name: item.id,
          provider: 'openai',
          description: 'OpenAI chat model',
          supportsTools: true,
        });
      }
    }

    return matched.length > 0 ? matched : CONFIGURED_OPENAI_MODELS;
  },

  async validateKey(apiKey: string): Promise<{ valid: boolean; error?: string; models: ModelDefinition[] }> {
    try {
      const models = await this.listModels(apiKey);
      return { valid: true, models };
    } catch (err) {
      return {
        valid: false,
        error: formatOpenAIError(err),
        models: CONFIGURED_OPENAI_MODELS,
      };
    }
  },

  async streamChat(params: StreamChatParams): Promise<StreamChatResult> {
    const maxOutputTokens = Math.min(Math.max(params.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, 256), 8192);
    const timeoutMs = Math.min(Math.max(params.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS, 5_000), 120_000);
    const client = createOpenAIClient(params.apiKey, timeoutMs);
    const tools = buildOpenAITools(params.enabledTools);

    const apiMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: params.systemInstruction },
      ...params.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const toolsUsed: string[] = [];
    const citations: CitationItem[] = [];
    let fullText = '';
    let totalInput = 0;
    let totalOutput = 0;
    let totalCombined = 0;
    let allRoundsHaveSplit = true;
    let anyRoundHasTotal = false;

    const MAX_TOOL_ROUNDS = 3;
    const isReasoningModel = /^(o1|o3|o4)/.test(params.model);

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (params.abortSignal?.aborted) break;

        const roundStart = Date.now();
        const roundSignal = combineSignals(params.abortSignal, timeoutMs);

        const stream = await client.chat.completions.create(
          {
            model: params.model,
            messages: apiMessages,
            stream: true,
            stream_options: { include_usage: true },
            ...(isReasoningModel
              ? { max_completion_tokens: maxOutputTokens }
              : { max_tokens: maxOutputTokens }),
            ...(tools.length > 0 && round < MAX_TOOL_ROUNDS ? { tools } : {}),
          },
          { signal: roundSignal }
        );

        let roundText = '';
        let roundInputTokens: number | null = null;
        let roundOutputTokens: number | null = null;
        let roundTotalTokens: number | null = null;
        const toolCallAccumulator = new Map<number, { id: string; name: string; arguments: string }>();

        for await (const chunk of stream) {
          if (params.abortSignal?.aborted) break;

          if (chunk.usage) {
            if (typeof chunk.usage.prompt_tokens === 'number') {
              roundInputTokens = chunk.usage.prompt_tokens;
            }
            if (typeof chunk.usage.completion_tokens === 'number') {
              roundOutputTokens = chunk.usage.completion_tokens;
            }
            if (typeof chunk.usage.total_tokens === 'number') {
              roundTotalTokens = chunk.usage.total_tokens;
            }
          }

          const choice = chunk.choices?.[0];
          const delta = choice?.delta;

          if (delta?.content) {
            roundText += delta.content;
            fullText += delta.content;
            params.onDelta(delta.content);
          }

          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const existing = toolCallAccumulator.get(tc.index) ?? {
                id: tc.id || `call_${tc.index}`,
                name: tc.function?.name || '',
                arguments: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.arguments += tc.function.arguments;
              toolCallAccumulator.set(tc.index, existing);
            }
          }
        }

        const roundLatency = Date.now() - roundStart;
        const computedRoundTotal =
          roundTotalTokens ??
          (roundInputTokens !== null && roundOutputTokens !== null
            ? roundInputTokens + roundOutputTokens
            : null);

        if (roundInputTokens !== null && roundOutputTokens !== null) {
          totalInput += roundInputTokens;
          totalOutput += roundOutputTokens;
        } else {
          allRoundsHaveSplit = false;
        }
        if (computedRoundTotal !== null) {
          anyRoundHasTotal = true;
          totalCombined += computedRoundTotal;
        }

        params.onRoundUsage?.({
          inputTokens: roundInputTokens,
          outputTokens: roundOutputTokens,
          totalTokens: computedRoundTotal,
          latencyMs: roundLatency,
        });

        const pendingCalls = Array.from(toolCallAccumulator.values());
        if (pendingCalls.length === 0 || round >= MAX_TOOL_ROUNDS || params.abortSignal?.aborted) {
          break;
        }

        apiMessages.push({
          role: 'assistant',
          content: roundText || null,
          tool_calls: pendingCalls.map((c) => ({
            id: c.id,
            type: 'function' as const,
            function: {
              name: c.name,
              arguments: c.arguments || '{}',
            },
          })),
        });

        for (const call of pendingCalls) {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
          const query = typeof parsedArgs.query === 'string' ? parsedArgs.query : '';

          if (call.name === 'search_web' && params.enabledTools.allowWebSearch) {
            params.onStatus('Searching web via Tavily...');
            if (!toolsUsed.includes('Web Search')) {
              toolsUsed.push('Web Search');
              params.onToolUsed('Web Search');
            }
            const res = await params.toolContext.searchWeb(query);
            if (res.citations.length > 0) {
              citations.push(...res.citations);
              params.onCitations(res.citations);
            }
            apiMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: res.text,
            });
          } else if (call.name === 'search_knowledge_base' && params.enabledTools.allowKnowledgeBase) {
            params.onStatus('Searching uploaded documents...');
            if (!toolsUsed.includes('Doc')) {
              toolsUsed.push('Doc');
              params.onToolUsed('Doc');
            }
            const res = await params.toolContext.searchKnowledgeBase(query);
            if (res.citations.length > 0) {
              citations.push(...res.citations);
              params.onCitations(res.citations);
            }
            apiMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: res.text,
            });
          } else if (call.name === 'search_gmail' && params.enabledTools.allowGmail) {
            params.onStatus('Searching Gmail inbox...');
            if (!toolsUsed.includes('Gmail')) {
              toolsUsed.push('Gmail');
              params.onToolUsed('Gmail');
            }
            const res = await params.toolContext.searchGmail(query);
            if (res.citations.length > 0) {
              citations.push(...res.citations);
              params.onCitations(res.citations);
            }
            apiMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: res.text,
            });
          } else {
            apiMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: `Tool "${call.name}" is disabled or unauthorized.`,
            });
          }
        }

        params.onStatus('Synthesizing answer...');
      }
    } catch (err) {
      if (params.abortSignal?.aborted) {
        const inputTokens = allRoundsHaveSplit && anyRoundHasTotal ? totalInput : null;
        const outputTokens = allRoundsHaveSplit && anyRoundHasTotal ? totalOutput : null;
        const totalTokens = anyRoundHasTotal ? totalCombined : null;
        return {
          fullText,
          inputTokens,
          outputTokens,
          totalTokens,
          tokenSource: totalTokens !== null ? 'reported' : 'unavailable',
          toolsUsed,
          citations,
        };
      }
      throw new Error(formatOpenAIError(err));
    }

    const inputTokens = allRoundsHaveSplit && anyRoundHasTotal ? totalInput : null;
    const outputTokens = allRoundsHaveSplit && anyRoundHasTotal ? totalOutput : null;
    const totalTokens = anyRoundHasTotal ? totalCombined : null;

    return {
      fullText,
      inputTokens,
      outputTokens,
      totalTokens,
      tokenSource: totalTokens !== null ? 'reported' : 'unavailable',
      toolsUsed,
      citations,
    };
  },

  async summarizeHistory(
    apiKey: string,
    model: string,
    priorSummary: string,
    messages: ChatHistoryMessage[]
  ): Promise<SummarizeHistoryResult> {
    const client = createOpenAIClient(apiKey, 25_000);
    const transcript = messages
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 1500)}`)
      .join('\n\n');

    const isReasoningModel = /^(o1|o3|o4)/.test(model);
    const response = await client.chat.completions.create({
      model,
      ...(isReasoningModel ? { max_completion_tokens: 700 } : { max_tokens: 700 }),
      messages: [
        {
          role: 'system',
          content: 'Summarize the conversation factually in under 400 words, preserving key decisions, technical details, and user goals.',
        },
        {
          role: 'user',
          content: [priorSummary ? `Existing summary:\n${priorSummary}` : '', `Newer turns:\n${transcript}`]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
    });

    const inputTokens = typeof response.usage?.prompt_tokens === 'number' ? response.usage.prompt_tokens : null;
    const outputTokens = typeof response.usage?.completion_tokens === 'number' ? response.usage.completion_tokens : null;
    const totalTokens =
      typeof response.usage?.total_tokens === 'number'
        ? response.usage.total_tokens
        : inputTokens !== null && outputTokens !== null
          ? inputTokens + outputTokens
          : null;

    return {
      summary: (response.choices?.[0]?.message?.content ?? priorSummary).trim(),
      inputTokens,
      outputTokens,
      totalTokens,
    };
  },
};
