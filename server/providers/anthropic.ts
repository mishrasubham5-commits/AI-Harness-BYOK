import { CONFIGURED_ANTHROPIC_MODELS, type ModelDefinition } from '../config/models.ts';
import type {
  ChatHistoryMessage,
  CitationItem,
  LLMProviderAdapter,
  StreamChatParams,
  StreamChatResult,
  SummarizeHistoryResult,
} from './types.ts';

const ANTHROPIC_API_BASE = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TIMEOUT_MS = 60_000;

interface AnthropicTool {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

interface AnthropicContentBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
}

interface AnthropicMessageParam {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

function buildAnthropicHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey.trim(),
    'anthropic-version': ANTHROPIC_VERSION,
  };
}

function formatAnthropicError(status: number, bodyText: string): string {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('authentication_error') || lower.includes('invalid x-api-key')) {
    return 'Authentication failed with Anthropic (401). Check your Anthropic API key in Settings & API Keys.';
  }
  if (status === 429 || lower.includes('rate_limit_error')) {
    return 'Anthropic API rate limit or quota exceeded (429). Please retry shortly or check your billing limits.';
  }
  if (status === 404 || lower.includes('not_found_error')) {
    return 'The selected Anthropic Claude model is unavailable for your API key. Please select another model.';
  }
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return `Anthropic request failed: ${parsed.error.message}`;
    }
  } catch {
    // Fallback to raw message
  }
  return `Anthropic request failed (HTTP ${status}).`;
}

function buildAnthropicTools(enabled: StreamChatParams['enabledTools']): AnthropicTool[] {
  const tools: AnthropicTool[] = [];

  if (enabled.allowWebSearch) {
    tools.push({
      name: 'search_web',
      description:
        'Search the live web using Tavily for up-to-date facts, benchmarks, news, or documentation.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Focused web search query string.' },
        },
        required: ['query'],
      },
    });
  }

  if (enabled.allowKnowledgeBase) {
    tools.push({
      name: 'search_knowledge_base',
      description:
        "Search the user's uploaded temporary conversation documents and permanent Knowledge Base for relevant excerpts and citations.",
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keyword or topic query for uploaded documents.' },
        },
        required: ['query'],
      },
    });
  }

  if (enabled.allowGmail) {
    tools.push({
      name: 'search_gmail',
      description:
        "Search the user's connected Gmail inbox (read-only) using Gmail search syntax (e.g., 'is:unread', 'from:alice', 'in:inbox').",
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Gmail search query string.' },
        },
        required: ['query'],
      },
    });
  }

  return tools;
}

function combineSignals(userSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([userSignal, timeoutSignal]);
  }
  return userSignal;
}

export const anthropicAdapter: LLMProviderAdapter = {
  provider: 'anthropic',

  async listModels(apiKey: string): Promise<ModelDefinition[]> {
    const res = await fetch(`${ANTHROPIC_API_BASE}/models?limit=50`, {
      method: 'GET',
      headers: buildAnthropicHeaders(apiKey),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(formatAnthropicError(res.status, body));
    }

    const data = (await res.json()) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };
    const items = Array.isArray(data.data) ? data.data : [];
    const seen = new Set<string>();
    const discovered: ModelDefinition[] = [];

    for (const item of items) {
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id || seen.has(id) || !id.startsWith('claude-')) continue;
      seen.add(id);
      const configured = CONFIGURED_ANTHROPIC_MODELS.find((m) => m.id === id);
      discovered.push(
        configured ?? {
          id,
          name: item.display_name || id,
          provider: 'anthropic',
          description: 'Anthropic Claude language model',
          supportsTools: true,
        }
      );
    }

    // Prioritize configured known models that exist on account, then other discovered Claude models
    const result: ModelDefinition[] = [];
    const added = new Set<string>();
    for (const def of CONFIGURED_ANTHROPIC_MODELS) {
      if (discovered.length === 0 || seen.has(def.id)) {
        result.push(def);
        added.add(def.id);
      }
    }
    for (const item of discovered) {
      if (!added.has(item.id)) {
        result.push(item);
        added.add(item.id);
      }
    }
    return result.length > 0 ? result : CONFIGURED_ANTHROPIC_MODELS;
  },

  async validateKey(apiKey: string): Promise<{ valid: boolean; error?: string; models: ModelDefinition[] }> {
    try {
      const models = await this.listModels(apiKey);
      return { valid: true, models };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Failed to validate Anthropic API key.',
        models: CONFIGURED_ANTHROPIC_MODELS,
      };
    }
  },

  async streamChat(params: StreamChatParams): Promise<StreamChatResult> {
    const tools = buildAnthropicTools(params.enabledTools);
    const maxTokens = Math.min(Math.max(params.maxOutputTokens ?? DEFAULT_MAX_TOKENS, 256), 8192);
    const timeoutMs = Math.min(Math.max(params.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS, 5_000), 120_000);

    const apiMessages: AnthropicMessageParam[] = params.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const toolsUsed: string[] = [];
    const citations: CitationItem[] = [];
    let fullText = '';
    let totalInput = 0;
    let totalOutput = 0;
    let allRoundsReportedSplit = true;
    let anyUsageReported = false;

    const MAX_TOOL_ROUNDS = 3;

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (params.abortSignal?.aborted) break;

        const roundStart = Date.now();
        const signal = combineSignals(params.abortSignal, timeoutMs);

        const response = await fetch(`${ANTHROPIC_API_BASE}/messages`, {
          method: 'POST',
          headers: buildAnthropicHeaders(params.apiKey),
          body: JSON.stringify({
            model: params.model,
            max_tokens: maxTokens,
            system: params.systemInstruction,
            messages: apiMessages,
            stream: true,
            ...(tools.length > 0 && round < MAX_TOOL_ROUNDS ? { tools } : {}),
          }),
          signal,
        });

        if (!response.ok || !response.body) {
          const bodyText = await response.text().catch(() => '');
          throw new Error(formatAnthropicError(response.status, bodyText));
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        let roundInputTokens: number | null = null;
        let roundOutputTokens: number | null = null;
        const blocks = new Map<
          number,
          { type: 'text' | 'tool_use'; text: string; id: string; name: string; inputJson: string }
        >();

        while (true) {
          if (params.abortSignal?.aborted) break;
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const lines = rawEvent.split('\n');
            let dataPayload = '';
            for (const line of lines) {
              if (line.startsWith('data:')) {
                dataPayload += line.slice('data:'.length).trim();
              }
            }
            if (!dataPayload || dataPayload === '[DONE]') continue;

            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(dataPayload) as Record<string, unknown>;
            } catch {
              continue;
            }

            const evtType = parsed.type;
            if (evtType === 'error') {
              const errObj = parsed.error as { message?: string } | undefined;
              throw new Error(errObj?.message || 'Anthropic stream returned an error.');
            }

            if (evtType === 'message_start') {
              const msgObj = parsed.message as { usage?: { input_tokens?: number; output_tokens?: number } } | undefined;
              if (typeof msgObj?.usage?.input_tokens === 'number') {
                roundInputTokens = msgObj.usage.input_tokens;
              }
              if (typeof msgObj?.usage?.output_tokens === 'number') {
                roundOutputTokens = msgObj.usage.output_tokens;
              }
            } else if (evtType === 'content_block_start') {
              const idx = typeof parsed.index === 'number' ? parsed.index : 0;
              const block = parsed.content_block as { type?: string; id?: string; name?: string; text?: string } | undefined;
              if (block?.type === 'tool_use') {
                blocks.set(idx, {
                  type: 'tool_use',
                  text: '',
                  id: block.id || `tool_${idx}`,
                  name: block.name || '',
                  inputJson: '',
                });
              } else if (block?.type === 'text') {
                const initialText = block.text ?? '';
                blocks.set(idx, {
                  type: 'text',
                  text: initialText,
                  id: '',
                  name: '',
                  inputJson: '',
                });
                if (initialText) {
                  fullText += initialText;
                  params.onDelta(initialText);
                }
              }
            } else if (evtType === 'content_block_delta') {
              const idx = typeof parsed.index === 'number' ? parsed.index : 0;
              const delta = parsed.delta as { type?: string; text?: string; partial_json?: string } | undefined;
              const entry = blocks.get(idx);
              if (!entry || !delta) continue;

              if (delta.type === 'text_delta' && typeof delta.text === 'string') {
                entry.text += delta.text;
                fullText += delta.text;
                params.onDelta(delta.text);
              } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
                entry.inputJson += delta.partial_json;
              }
            } else if (evtType === 'message_delta') {
              const usage = parsed.usage as { input_tokens?: number; output_tokens?: number } | undefined;
              if (typeof usage?.input_tokens === 'number') {
                roundInputTokens = usage.input_tokens;
              }
              if (typeof usage?.output_tokens === 'number') {
                roundOutputTokens = usage.output_tokens;
              }
            }
          }
        }

        const roundLatency = Date.now() - roundStart;
        const roundTotal =
          roundInputTokens !== null && roundOutputTokens !== null
            ? roundInputTokens + roundOutputTokens
            : null;

        if (roundInputTokens !== null && roundOutputTokens !== null) {
          anyUsageReported = true;
          totalInput += roundInputTokens;
          totalOutput += roundOutputTokens;
        } else {
          allRoundsReportedSplit = false;
        }

        params.onRoundUsage?.({
          inputTokens: roundInputTokens,
          outputTokens: roundOutputTokens,
          totalTokens: roundTotal,
          latencyMs: roundLatency,
        });

        const assistantContent: AnthropicContentBlock[] = [];
        const pendingToolUses: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];

        for (const [, block] of Array.from(blocks.entries()).sort((a, b) => a[0] - b[0])) {
          if (block.type === 'text' && block.text) {
            assistantContent.push({ type: 'text', text: block.text });
          } else if (block.type === 'tool_use' && block.name) {
            let parsedInput: Record<string, unknown> = {};
            try {
              parsedInput = JSON.parse(block.inputJson || '{}') as Record<string, unknown>;
            } catch {
              parsedInput = {};
            }
            assistantContent.push({
              type: 'tool_use',
              id: block.id,
              name: block.name,
              input: parsedInput,
            });
            pendingToolUses.push({ id: block.id, name: block.name, input: parsedInput });
          }
        }

        if (pendingToolUses.length === 0 || round >= MAX_TOOL_ROUNDS || params.abortSignal?.aborted) {
          break;
        }

        apiMessages.push({
          role: 'assistant',
          content: assistantContent,
        });

        const toolResults: AnthropicContentBlock[] = [];
        for (const call of pendingToolUses) {
          const query = typeof call.input?.query === 'string' ? call.input.query : '';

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
            toolResults.push({
              type: 'tool_result',
              tool_use_id: call.id,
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
            toolResults.push({
              type: 'tool_result',
              tool_use_id: call.id,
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
            toolResults.push({
              type: 'tool_result',
              tool_use_id: call.id,
              content: res.text,
            });
          } else {
            toolResults.push({
              type: 'tool_result',
              tool_use_id: call.id,
              content: `Tool "${call.name}" is disabled or unauthorized.`,
            });
          }
        }

        apiMessages.push({
          role: 'user',
          content: toolResults,
        });
        params.onStatus('Synthesizing answer...');
      }
    } catch (err) {
      if (params.abortSignal?.aborted) {
        const inputTokens = allRoundsReportedSplit && anyUsageReported ? totalInput : null;
        const outputTokens = allRoundsReportedSplit && anyUsageReported ? totalOutput : null;
        const totalTokens = inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null;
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
      if (err instanceof Error) throw err;
      throw new Error('Anthropic streaming request failed.');
    }

    const inputTokens = allRoundsReportedSplit && anyUsageReported ? totalInput : null;
    const outputTokens = allRoundsReportedSplit && anyUsageReported ? totalOutput : null;
    const totalTokens = inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null;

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
    const transcript = messages
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 1500)}`)
      .join('\n\n');

    const prompt = [
      'Summarize the conversation below into concise bullet points preserving key facts, decisions, code identifiers, constraints, and user goals.',
      priorSummary ? `Existing summary:\n${priorSummary}` : '',
      `Newer turns:\n${transcript}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await fetch(`${ANTHROPIC_API_BASE}/messages`, {
      method: 'POST',
      headers: buildAnthropicHeaders(apiKey),
      body: JSON.stringify({
        model,
        max_tokens: 700,
        system: 'Produce a factual, compact summary under 400 words. Do not invent details.',
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(25_000),
    });

    if (!response.ok) {
      return {
        summary: priorSummary,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
      };
    }

    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim();

    const inputTokens = typeof data.usage?.input_tokens === 'number' ? data.usage.input_tokens : null;
    const outputTokens = typeof data.usage?.output_tokens === 'number' ? data.usage.output_tokens : null;
    const totalTokens =
      inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null;

    return {
      summary: text || priorSummary,
      inputTokens,
      outputTokens,
      totalTokens,
    };
  },
};
