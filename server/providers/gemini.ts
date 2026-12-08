import { GoogleGenAI, Type, type Content, type FunctionDeclaration, type Part } from '@google/genai';
import {
  CONFIGURED_GEMINI_MODELS,
  DEPRECATED_GEMINI_MODELS,
  type ModelDefinition,
} from '../config/models.ts';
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

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function combineSignals(userSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([userSignal, timeoutSignal]);
  }
  return userSignal;
}

function buildToolDeclarations(params: StreamChatParams['enabledTools']): FunctionDeclaration[] {
  const declarations: FunctionDeclaration[] = [];

  if (params.allowWebSearch) {
    declarations.push({
      name: 'search_web',
      description:
        'Search the live web using Tavily for up-to-date facts, benchmarks, news, documentation, or external references.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Focused web search query string.',
          },
        },
        required: ['query'],
      },
    });
  }

  if (params.allowKnowledgeBase) {
    declarations.push({
      name: 'search_knowledge_base',
      description:
        "Search the user's uploaded temporary conversation documents and permanent Knowledge Base documents for relevant excerpts and page citations.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Semantic search query describing the information needed from uploaded documents.',
          },
        },
        required: ['query'],
      },
    });
  }

  if (params.allowGmail) {
    declarations.push({
      name: 'search_gmail',
      description:
        "Search the user's connected Gmail inbox (read-only) using standard Gmail search syntax (e.g., 'is:unread', 'from:alice', 'invoice', or 'in:inbox').",
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Gmail search query string.',
          },
        },
        required: ['query'],
      },
    });
  }

  return declarations;
}

function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('401') || msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
    return 'Authentication failed with Google Gemini. Verify your Gemini API key in Settings & API Keys.';
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API quota or rate limit exceeded (429). Check your Google AI Studio billing/quota.';
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return 'The selected Gemini model is not available for your API key. Please select another model.';
  }
  if (msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('timed out')) {
    return 'Gemini request timed out before completion. Please try again.';
  }
  return `Gemini request failed: ${msg}`;
}

export const geminiAdapter: LLMProviderAdapter = {
  provider: 'gemini',

  async listModels(apiKey: string): Promise<ModelDefinition[]> {
    const ai = createGeminiClient(apiKey);
    const pager = await ai.models.list();
    const discovered: ModelDefinition[] = [];
    const seen = new Set<string>();

    for await (const m of pager) {
      const rawName = m.name ?? '';
      const id = rawName.startsWith('models/') ? rawName.slice('models/'.length) : rawName;
      if (!id || !id.startsWith('gemini-')) continue;
      if (DEPRECATED_GEMINI_MODELS.has(id)) continue;
      if (id.includes('embedding') || id.includes('tts') || id.includes('image') || id.includes('live')) continue;
      const methods = m.supportedActions ?? [];
      if (methods.length > 0 && !methods.includes('generateContent')) continue;
      if (seen.has(id)) continue;
      seen.add(id);

      const configured = CONFIGURED_GEMINI_MODELS.find((c) => c.id === id);
      discovered.push(
        configured ?? {
          id,
          name: m.displayName || id,
          provider: 'gemini',
          description: m.description?.slice(0, 120) || 'Gemini language model',
          supportsTools: true,
        }
      );
    }

    const result: ModelDefinition[] = [];
    const resultIds = new Set<string>();
    for (const def of CONFIGURED_GEMINI_MODELS) {
      if (discovered.length === 0 || seen.has(def.id)) {
        result.push(def);
        resultIds.add(def.id);
      }
    }
    for (const item of discovered) {
      if (!resultIds.has(item.id)) {
        result.push(item);
        resultIds.add(item.id);
      }
    }
    return result.length > 0 ? result : CONFIGURED_GEMINI_MODELS;
  },

  async validateKey(apiKey: string): Promise<{ valid: boolean; error?: string; models: ModelDefinition[] }> {
    try {
      const models = await this.listModels(apiKey);
      return { valid: true, models };
    } catch (err) {
      return {
        valid: false,
        error: formatGeminiError(err),
        models: CONFIGURED_GEMINI_MODELS,
      };
    }
  },

  async streamChat(params: StreamChatParams): Promise<StreamChatResult> {
    const ai = createGeminiClient(params.apiKey);
    const declarations = buildToolDeclarations(params.enabledTools);
    const tools = declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined;
    const maxOutputTokens = Math.min(Math.max(params.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, 256), 8192);
    const timeoutMs = Math.min(Math.max(params.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS, 5_000), 120_000);

    const contents: Content[] = params.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const toolsUsed: string[] = [];
    const citations: CitationItem[] = [];
    let fullText = '';
    let totalInput = 0;
    let totalOutput = 0;
    let totalCombined = 0;
    let allRoundsHaveSplit = true;
    let anyRoundHasTotal = false;

    const MAX_TOOL_ROUNDS = 3;

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (params.abortSignal?.aborted) break;

        const roundStart = Date.now();
        const roundSignal = combineSignals(params.abortSignal, timeoutMs);

        const stream = await ai.models.generateContentStream({
          model: params.model,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            maxOutputTokens,
            abortSignal: roundSignal,
            ...(tools && round < MAX_TOOL_ROUNDS ? { tools } : {}),
          },
        });

        const modelParts: Part[] = [];
        const pendingCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];
        let roundInputTokens: number | null = null;
        let roundOutputTokens: number | null = null;
        let roundTotalTokens: number | null = null;

        for await (const chunk of stream) {
          if (params.abortSignal?.aborted) break;

          const meta = chunk.usageMetadata;
          if (meta) {
            if (typeof meta.promptTokenCount === 'number') {
              roundInputTokens = meta.promptTokenCount;
            }
            if (typeof meta.candidatesTokenCount === 'number') {
              roundOutputTokens = meta.candidatesTokenCount;
            }
            if (typeof meta.totalTokenCount === 'number') {
              roundTotalTokens = meta.totalTokenCount;
            }
          }

          const candidateParts = chunk.candidates?.[0]?.content?.parts;
          if (candidateParts && candidateParts.length > 0) {
            for (const part of candidateParts) {
              if (part.functionCall) {
                modelParts.push(part);
                pendingCalls.push({
                  id: part.functionCall.id,
                  name: part.functionCall.name ?? '',
                  args: (part.functionCall.args as Record<string, unknown>) ?? {},
                });
              } else if (part.text) {
                modelParts.push(part);
              }
            }
          }

          if (chunk.text) {
            fullText += chunk.text;
            params.onDelta(chunk.text);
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

        if (pendingCalls.length === 0 || round >= MAX_TOOL_ROUNDS || params.abortSignal?.aborted) {
          break;
        }

        contents.push({ role: 'model', parts: modelParts });

        const responseParts: Part[] = [];
        for (const call of pendingCalls) {
          const query = typeof call.args?.query === 'string' ? call.args.query : '';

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
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { result: res.text },
              },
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
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { result: res.text },
              },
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
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { result: res.text },
              },
            });
          } else {
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { error: `Tool "${call.name}" is disabled or unauthorized.` },
              },
            });
          }
        }

        contents.push({ role: 'user', parts: responseParts });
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
      throw new Error(formatGeminiError(err));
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
    const ai = createGeminiClient(apiKey);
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

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        maxOutputTokens: 700,
        abortSignal: AbortSignal.timeout(25_000),
        systemInstruction: 'Produce a factual, compact summary under 400 words. Do not invent details.',
      },
    });

    const meta = response.usageMetadata;
    const inputTokens = typeof meta?.promptTokenCount === 'number' ? meta.promptTokenCount : null;
    const outputTokens = typeof meta?.candidatesTokenCount === 'number' ? meta.candidatesTokenCount : null;
    const totalTokens =
      typeof meta?.totalTokenCount === 'number'
        ? meta.totalTokenCount
        : inputTokens !== null && outputTokens !== null
          ? inputTokens + outputTokens
          : null;

    return {
      summary: (response.text ?? priorSummary).trim(),
      inputTokens,
      outputTokens,
      totalTokens,
    };
  },
};
