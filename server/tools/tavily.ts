export interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
  score?: number;
}

export interface WebSearchResponse {
  available: boolean;
  results: WebSearchResultItem[];
  error?: string;
}

function resolveTavilyApiKey(userApiKey?: string | null): string | null {
  const userTrimmed = userApiKey?.trim();
  if (userTrimmed) return userTrimmed;
  return null;
}

export function isTavilyConfigured(userApiKey?: string | null): boolean {
  return Boolean(resolveTavilyApiKey(userApiKey));
}

export async function validateTavilyKey(apiKey: string): Promise<{ valid: boolean; error?: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a Tavily API key.' };
  }

  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: trimmed,
        query: 'technology news',
        search_depth: 'basic',
        max_results: 1,
        include_answer: false,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 401 || response.status === 403) {
      return { valid: false, error: 'Authentication failed (401). Check your Tavily API key.' };
    }
    if (response.status === 429) {
      return { valid: false, error: 'Tavily API key quota or rate limit exceeded (429).' };
    }
    if (!response.ok) {
      return { valid: false, error: `Tavily validation failed with HTTP ${response.status}.` };
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      error: `Failed to validate Tavily API key: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

export async function runTavilySearch(
  query: string,
  maxResults = 5,
  userApiKey?: string | null,
  topic: 'general' | 'news' = 'general'
): Promise<WebSearchResponse> {
  const apiKey = resolveTavilyApiKey(userApiKey);
  if (!apiKey) {
    return {
      available: false,
      results: [],
      error:
        'Web search requires a Tavily API key. Connect your Tavily API key in Settings & API Keys or Connected Apps.',
    };
  }

  const trimmedQuery = query.trim().slice(0, 400);
  if (!trimmedQuery) {
    return { available: true, results: [] };
  }

  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        api_key: apiKey,
        query: trimmedQuery,
        topic,
        search_depth: 'basic',
        max_results: Math.min(Math.max(maxResults, 1), 6),
        include_answer: false,
        include_raw_content: false,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (response.status === 401 || response.status === 403) {
      return {
        available: false,
        results: [],
        error: 'Tavily web search rejected the API key (401/403). Please update your Tavily key.',
      };
    }

    if (response.status === 429) {
      return {
        available: true,
        results: [],
        error: 'Tavily web search quota or rate limit exceeded (429). Please retry shortly.',
      };
    }

    if (!response.ok) {
      return {
        available: true,
        results: [],
        error: `Tavily search failed with HTTP ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
    };

    const sanitized = (data.results ?? [])
      .filter((item) => typeof item.url === 'string' && /^https?:\/\//i.test(item.url))
      .map((item) => ({
        title: String(item.title || item.url || 'Web Result').slice(0, 200),
        url: String(item.url),
        content: String(item.content || '').slice(0, 1500),
        score: typeof item.score === 'number' ? item.score : undefined,
      }));

    return {
      available: true,
      results: sanitized,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error during Tavily web search.';
    return {
      available: true,
      results: [],
      error: `Web search failed: ${msg}`,
    };
  }
}
