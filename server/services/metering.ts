import type { ProviderId } from '../config/models.ts';

export interface ModelPricingUsdPerMillion {
  input: number;
  output: number;
}

/**
 * USD -> INR conversion rate used for estimated API cost display.
 * Configurable via USD_TO_INR_RATE env var; defaults to 85.5 INR per USD.
 */
export function getUsdToInrRate(): number {
  const parsed = Number(process.env.USD_TO_INR_RATE);
  if (Number.isFinite(parsed) && parsed > 0 && parsed < 500) {
    return parsed;
  }
  return 85.5;
}

/**
 * Published per-1M token pricing in USD for known models.
 * Unknown/custom models intentionally return null so cost is reported honestly as unavailable.
 */
const MODEL_PRICING_USD_PER_1M: Record<string, ModelPricingUsdPerMillion> = {
  // OpenAI
  'gpt-4o': { input: 2.5, output: 10.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4.1': { input: 2.0, output: 8.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4 },
  'o3-mini': { input: 1.1, output: 4.4 },
  'o4-mini': { input: 1.1, output: 4.4 },

  // Google Gemini
  'gemini-4-hydrogen': { input: 0.15, output: 0.6 },
  'gemini-4-neon': { input: 1.25, output: 5.0 },
  'gemini-4-carbon': { input: 2.5, output: 10.0 },
  'gemini-3.1-flash-lite': { input: 0.075, output: 0.3 },
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },

  // Anthropic Claude
  'claude-sonnet-4-20250514': { input: 3.0, output: 15.0 },
  'claude-3-7-sonnet-20250219': { input: 3.0, output: 15.0 },
  'claude-3-5-sonnet-20241022': { input: 3.0, output: 15.0 },
  'claude-3-5-haiku-20241022': { input: 0.8, output: 4.0 },
  'claude-opus-4-20250514': { input: 15.0, output: 75.0 },
};

export function lookupModelPricing(modelId: string): ModelPricingUsdPerMillion | null {
  const normalized = modelId.trim().toLowerCase();
  if (MODEL_PRICING_USD_PER_1M[normalized]) {
    return MODEL_PRICING_USD_PER_1M[normalized];
  }
  // Match dated snapshots against base prefix (e.g. gpt-4o-2024-11-20)
  for (const [key, pricing] of Object.entries(MODEL_PRICING_USD_PER_1M)) {
    if (normalized.startsWith(`${key}-`)) {
      return pricing;
    }
  }
  return null;
}

export interface InvocationRecord {
  kind: 'llm' | 'summarization' | 'tool';
  name: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
  status: 'success' | 'error';
}

export type TokenSource = 'reported' | 'unavailable';

export interface ExecutionMetadata {
  provider: ProviderId;
  model: string;
  executedAtIso: string;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  tokenSource: TokenSource;
  estimatedCostUsd: number | null;
  estimatedCostInr: number | null;
  costAvailable: boolean;
  toolsUsed: string[];
  toolCallCount: number;
  providerRounds: number;
  invocations: InvocationRecord[];
}

export function estimateCostFromTokens(params: {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}): {
  estimatedCostUsd: number | null;
  estimatedCostInr: number | null;
  costAvailable: boolean;
} {
  const pricing = lookupModelPricing(params.model);
  if (!pricing) {
    return { estimatedCostUsd: null, estimatedCostInr: null, costAvailable: false };
  }

  // Require reported token figures; never fabricate cost from missing/estimated counts
  if (params.inputTokens !== null && params.outputTokens !== null) {
    const usd =
      (params.inputTokens / 1_000_000) * pricing.input +
      (params.outputTokens / 1_000_000) * pricing.output;
    const inr = usd * getUsdToInrRate();
    return {
      estimatedCostUsd: Number(usd.toFixed(6)),
      estimatedCostInr: Number(inr.toFixed(4)),
      costAvailable: true,
    };
  }

  // If provider reported only totalTokens without input/output breakdown, we cannot verify split pricing
  return { estimatedCostUsd: null, estimatedCostInr: null, costAvailable: false };
}

export function createExecutionMeter(provider: ProviderId, model: string) {
  const startMs = Date.now();
  const invocations: InvocationRecord[] = [];
  const toolsUsed = new Set<string>();
  let toolCallCount = 0;
  let providerRounds = 0;

  return {
    recordLlmCall(entry: {
      kind: 'llm' | 'summarization';
      name: string;
      inputTokens: number | null;
      outputTokens: number | null;
      totalTokens: number | null;
      latencyMs: number;
      status: 'success' | 'error';
    }) {
      if (entry.kind === 'llm') {
        providerRounds++;
      }
      invocations.push(entry);
    },

    recordToolCall(entry: {
      toolLabel: string;
      toolName: string;
      latencyMs: number;
      status: 'success' | 'error';
    }) {
      toolCallCount++;
      if (entry.toolLabel) {
        toolsUsed.add(entry.toolLabel);
      }
      invocations.push({
        kind: 'tool',
        name: entry.toolName,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        latencyMs: entry.latencyMs,
        status: entry.status,
      });
    },

    markToolLabel(label: string) {
      if (label) toolsUsed.add(label);
    },

    finalize(): ExecutionMetadata {
      const latencyMs = Math.max(0, Date.now() - startMs);
      const llmInvocations = invocations.filter((i) => i.kind === 'llm' || i.kind === 'summarization');

      let hasReportedTotal = false;
      let hasReportedSplit = llmInvocations.length > 0;
      let sumInput = 0;
      let sumOutput = 0;
      let sumTotal = 0;

      for (const inv of llmInvocations) {
        if (inv.inputTokens !== null && inv.outputTokens !== null) {
          sumInput += inv.inputTokens;
          sumOutput += inv.outputTokens;
        } else {
          hasReportedSplit = false;
        }

        const invTotal =
          inv.totalTokens !== null
            ? inv.totalTokens
            : inv.inputTokens !== null && inv.outputTokens !== null
              ? inv.inputTokens + inv.outputTokens
              : null;

        if (invTotal !== null) {
          hasReportedTotal = true;
          sumTotal += invTotal;
        }
      }

      const inputTokens = hasReportedSplit ? sumInput : null;
      const outputTokens = hasReportedSplit ? sumOutput : null;
      const totalTokens = hasReportedTotal ? sumTotal : null;
      const tokenSource: TokenSource = totalTokens !== null ? 'reported' : 'unavailable';

      const cost = estimateCostFromTokens({
        model,
        inputTokens,
        outputTokens,
        totalTokens,
      });

      return {
        provider,
        model,
        executedAtIso: new Date().toISOString(),
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        tokenSource,
        estimatedCostUsd: cost.estimatedCostUsd,
        estimatedCostInr: cost.estimatedCostInr,
        costAvailable: cost.costAvailable,
        toolsUsed: Array.from(toolsUsed),
        toolCallCount,
        providerRounds,
        invocations,
      };
    },
  };
}
