import { auth } from './firebase';
import type {
  BriefScheduleConfig,
  CitationItem,
  DailyBriefReport,
  DocumentChunkRecord,
  EncryptedEnvelope,
  GmailConnectionStatus,
  GmailEmailPreview,
  InternalVaultSlot,
  KeyStatus,
  ModelOption,
  ProviderId,
  ServerConfigStatus,
  TokenSource,
  VaultKeyId,
  WebSearchMode,
} from '../types/workspace';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to perform this action.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

function isLikelyHtml(text: string, contentType: string | null): boolean {
  if (contentType && contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  const contentType = res.headers.get('content-type');
  if (isLikelyHtml(text, contentType)) {
    if (res.status === 413) {
      throw new Error('Request payload exceeds the 20 MB maximum upload limit.');
    }
    if (res.status === 502 || res.status === 504) {
      throw new Error(`Upload or request timed out at the gateway (HTTP ${res.status}). Please retry with a smaller file.`);
    }
    throw new Error(`Server returned an HTML error page instead of JSON (HTTP ${res.status}). Please refresh and retry.`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    if (!res.ok) {
      if (res.status === 413) {
        throw new Error('File exceeds the 20 MB maximum upload limit.');
      }
      throw new Error(`Request failed (HTTP ${res.status}).`);
    }
    throw new Error('Received a malformed non-JSON response from the server.');
  }
}

export async function fetchConfigStatus(): Promise<ServerConfigStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/config/status', { headers });
  if (!res.ok) throw new Error('Failed to load workspace configuration status.');
  return await parseJsonSafe<ServerConfigStatus>(res);
}

export async function hydrateCredentialsApi(envelopes: EncryptedEnvelope[]): Promise<{
  restored: InternalVaultSlot[];
  invalid: InternalVaultSlot[];
  statuses: Record<VaultKeyId, KeyStatus>;
  gmailStatus: GmailConnectionStatus;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/credentials/hydrate', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ envelopes }),
  });
  const data = await parseJsonSafe<{
    restored: InternalVaultSlot[];
    invalid: InternalVaultSlot[];
    statuses: Record<VaultKeyId, KeyStatus>;
    gmailStatus: GmailConnectionStatus;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to restore encrypted credentials.');
  return data;
}

export async function fetchKeyStatuses(): Promise<Record<VaultKeyId, KeyStatus>> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/keys/status', { headers });
  const data = await parseJsonSafe<{ statuses: Record<VaultKeyId, KeyStatus>; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load API key statuses.');
  return data.statuses;
}

export async function saveApiKey(
  provider: VaultKeyId,
  apiKey: string
): Promise<{ status: KeyStatus; models: ModelOption[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/keys', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, apiKey }),
  });
  const data = await parseJsonSafe<{ status: KeyStatus; models: ModelOption[]; error?: string }>(res);
  if (!res.ok) {
    const error = new Error(data.error || 'API key validation failed.') as Error & { status?: KeyStatus };
    error.status = data.status;
    throw error;
  }
  return data;
}

export async function validateStoredApiKey(
  provider: VaultKeyId
): Promise<{ status: KeyStatus; models: ModelOption[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/keys/${provider}/validate`, {
    method: 'POST',
    headers,
  });
  const data = await parseJsonSafe<{ status: KeyStatus; models: ModelOption[]; error?: string }>(res);
  if (!res.ok) {
    const error = new Error(data.error || 'Stored key validation failed.') as Error & { status?: KeyStatus };
    error.status = data.status;
    throw error;
  }
  return data;
}

export async function deleteStoredApiKey(provider: VaultKeyId): Promise<KeyStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/keys/${provider}`, {
    method: 'DELETE',
    headers,
  });
  const data = await parseJsonSafe<{ status: KeyStatus; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to delete API key.');
  return data.status;
}

export async function fetchAvailableModels(): Promise<Record<ProviderId, ModelOption[]>> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/models', { headers });
  const data = await parseJsonSafe<Record<ProviderId, ModelOption[]> & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load available models.');
  return data;
}

export async function fetchGmailStatus(): Promise<GmailConnectionStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gmail/status', { headers });
  const data = await parseJsonSafe<GmailConnectionStatus & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load Gmail connection status.');
  return data;
}

export async function connectGmailOAuthSession(
  accessToken: string,
  emailHint?: string
): Promise<GmailConnectionStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gmail/oauth/connect', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken, emailHint }),
  });
  const data = await parseJsonSafe<GmailConnectionStatus & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to connect Gmail OAuth session.');
  return data;
}

export async function fetchGmailOfflineAuthUrl(redirectUri?: string): Promise<{ url: string; state: string; scope: string }> {
  const headers = await getAuthHeaders();
  const qs = redirectUri ? `?redirectUri=${encodeURIComponent(redirectUri)}` : '';
  const res = await fetch(`/api/gmail/oauth/auth-url${qs}`, { headers });
  const data = await parseJsonSafe<{ url: string; state: string; scope: string; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Offline Gmail OAuth is not configured on the server.');
  return data;
}

export async function exchangeGmailOAuthCode(code: string, redirectUri?: string): Promise<GmailConnectionStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gmail/oauth/exchange', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, redirectUri }),
  });
  const data = await parseJsonSafe<GmailConnectionStatus & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to exchange Google OAuth authorization code.');
  return data;
}

export async function disconnectGmailOAuth(accessToken?: string | null): Promise<GmailConnectionStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/gmail', {
    method: 'DELETE',
    headers: {
      ...headers,
      ...(accessToken ? { 'X-Gmail-Access-Token': accessToken } : {}),
    },
  });
  const data = await parseJsonSafe<GmailConnectionStatus & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to disconnect Gmail.');
  return data;
}

export async function fetchGmailRecent(
  gmailAccessToken?: string | null,
  query = 'in:inbox'
): Promise<{ profile: { emailAddress: string; messagesTotal?: number }; messages: GmailEmailPreview[] }> {
  const headers = await getAuthHeaders();
  const url = `/api/gmail/recent?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      ...headers,
      ...(gmailAccessToken ? { 'X-Gmail-Access-Token': gmailAccessToken } : {}),
    },
  });
  const data = await parseJsonSafe<{
    profile: { emailAddress: string; messagesTotal?: number };
    messages: GmailEmailPreview[];
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load Gmail inbox.');
  return data;
}

export async function fetchDailyBriefs(): Promise<DailyBriefReport[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/briefs', { headers });
  const data = await parseJsonSafe<{ briefs: DailyBriefReport[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load Daily Brief history.');
  return Array.isArray(data.briefs) ? data.briefs : [];
}

export async function generateDailyBriefApi(params: {
  timezone: string;
  provider: ProviderId;
  model: string;
  gmailAccessToken?: string | null;
}): Promise<{ alreadyExisted: boolean; brief: DailyBriefReport }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/briefs/generate', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      ...(params.gmailAccessToken ? { 'X-Gmail-Access-Token': params.gmailAccessToken } : {}),
    },
    body: JSON.stringify({
      timezone: params.timezone,
      provider: params.provider,
      model: params.model,
    }),
  });
  const data = await parseJsonSafe<{ alreadyExisted: boolean; brief: DailyBriefReport; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to generate Daily Brief.');
  return data;
}

export async function fetchBriefScheduleConfig(timezone: string): Promise<BriefScheduleConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/briefs/schedule/config?timezone=${encodeURIComponent(timezone)}`, { headers });
  const data = await parseJsonSafe<{ schedule: BriefScheduleConfig; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load Daily Brief schedule.');
  return data.schedule;
}

export async function updateBriefScheduleConfig(
  patch: Partial<Pick<BriefScheduleConfig, 'enabled' | 'timeHHMM' | 'timezone' | 'recurringConsent' | 'defaultProvider' | 'defaultModel'>>
): Promise<BriefScheduleConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/briefs/schedule/config', {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafe<{ schedule: BriefScheduleConfig; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to update Daily Brief schedule.');
  return data.schedule;
}

export interface UploadDocumentResult {
  documentId: string;
  name: string;
  fileType: 'pdf' | 'docx' | 'txt';
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  indexMode: 'gemini' | 'openai' | 'lexical';
  storagePath: string;
  chunks: DocumentChunkRecord[];
  scope: 'temporary' | 'permanent';
  conversationId: string;
  status: 'indexed';
  latencyMs?: number;
  executedAtIso?: string;
}

export async function uploadDocumentForRag(params: {
  file: File;
  documentId: string;
  scope: 'temporary' | 'permanent';
  conversationId: string;
  onPhaseChange?: (phase: 'uploading' | 'processing') => void;
}): Promise<UploadDocumentResult> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('documentId', params.documentId);
  formData.append('scope', params.scope);
  formData.append('conversationId', params.conversationId);
  formData.append('file', params.file);

  return await new Promise<UploadDocumentResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents/upload', true);
    xhr.setRequestHeader('Authorization', headers.Authorization);
    xhr.timeout = 90_000;

    params.onPhaseChange?.('uploading');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.loaded >= evt.total) {
        params.onPhaseChange?.('processing');
      }
    };
    xhr.upload.onload = () => {
      params.onPhaseChange?.('processing');
    };

    xhr.onload = () => {
      const text = xhr.responseText || '';
      const contentType = xhr.getResponseHeader('content-type');
      if (isLikelyHtml(text, contentType)) {
        if (xhr.status === 413) {
          reject(new Error('File exceeds the maximum upload limit accepted by the server (20 MB).'));
          return;
        }
        reject(new Error(`Document upload received an unexpected HTML response (HTTP ${xhr.status}). Please refresh or check file size (< 20 MB).`));
        return;
      }

      let parsed: Partial<UploadDocumentResult> & { error?: string };
      try {
        parsed = JSON.parse(text) as Partial<UploadDocumentResult> & { error?: string };
      } catch {
        reject(new Error(`Document upload returned an invalid response (HTTP ${xhr.status}).`));
        return;
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(parsed.error || `Document upload failed (HTTP ${xhr.status}).`));
        return;
      }
      resolve(parsed as UploadDocumentResult);
    };

    xhr.onerror = () => {
      reject(new Error('Network error during document upload. Check your connection and try again.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Document upload and extraction timed out. Try a smaller file.'));
    };

    xhr.send(formData);
  });
}

export async function hydrateDocumentChunksApi(chunks: DocumentChunkRecord[]): Promise<number> {
  if (chunks.length === 0) return 0;
  const headers = await getAuthHeaders();
  const res = await fetch('/api/documents/hydrate', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ chunks }),
  });
  const data = await parseJsonSafe<{ hydrated?: number; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to restore indexed document chunks.');
  return typeof data.hydrated === 'number' ? data.hydrated : 0;
}

export async function deleteDocumentVectorsApi(documentId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(data.error || 'Failed to delete document vectors.');
  }
}

export async function cleanupTempDocumentsApi(conversationId?: string): Promise<string[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/documents/cleanup', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId }),
  });
  if (!res.ok) return [];
  const data = await parseJsonSafe<{ removedIds?: unknown }>(res);
  return Array.isArray(data.removedIds) ? (data.removedIds as string[]) : [];
}

export interface StreamChatDonePayload {
  fullText: string;
  tokenCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  tokenSource: TokenSource;
  estimatedCostUsd: number | null;
  estimatedCostInr: number | null;
  costAvailable: boolean;
  toolCallCount: number;
  providerRounds: number;
  executedAtIso: string;
  latencyMs: number;
  provider: ProviderId;
  model: string;
  toolsUsed: string[];
  citations: CitationItem[];
  summary: string;
  summaryUpToMessageCount: number;
}

export interface StreamChatCallbacks {
  onStatus: (message: string) => void;
  onDelta: (text: string) => void;
  onToolUsed: (tool: string) => void;
  onCitations: (citations: CitationItem[]) => void;
  onSummary: (summary: string, upToCount: number) => void;
  onDone: (payload: StreamChatDonePayload) => void;
  onError: (errorMessage: string) => void;
}

export async function streamChatCompletion(
  payload: {
    conversationId: string;
    provider: ProviderId;
    model: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    priorSummary: string;
    summaryUpToMessageCount: number;
    webSearchMode: WebSearchMode;
    gmailToolRequested: boolean;
    attachedDocumentIds: string[];
    customInstructions: {
      aboutYou: string;
      communicationStyle: string;
      responseFormat: string;
      aiRole: string;
      additionalInstructions: string;
    };
  },
  callbacks: StreamChatCallbacks,
  abortSignal: AbortSignal,
  gmailAccessToken?: string | null
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      ...(gmailAccessToken ? { 'X-Gmail-Access-Token': gmailAccessToken } : {}),
    },
    body: JSON.stringify(payload),
    signal: abortSignal,
  });

  if (!res.ok || !res.body) {
    const errBody = await parseJsonSafe<{ error?: string }>(res).catch((e) => ({
      error: e instanceof Error ? e.message : `HTTP ${res.status}`,
    }));
    callbacks.onError(errBody.error || 'Failed to connect to AI Harness.');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedTerminal = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const block of parts) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice('event:'.length).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice('data:'.length).trim();
          }
        }
        if (!dataLine) continue;

        const parsed = JSON.parse(dataLine);
        if (eventName === 'status') {
          callbacks.onStatus(parsed.message ?? '');
        } else if (eventName === 'delta') {
          callbacks.onDelta(parsed.text ?? '');
        } else if (eventName === 'tool') {
          if (parsed.tool) callbacks.onToolUsed(parsed.tool);
        } else if (eventName === 'citations') {
          if (Array.isArray(parsed.citations)) callbacks.onCitations(parsed.citations);
        } else if (eventName === 'summary') {
          callbacks.onSummary(parsed.summary ?? '', parsed.summaryUpToMessageCount ?? 0);
        } else if (eventName === 'done') {
          receivedTerminal = true;
          callbacks.onDone(parsed);
        } else if (eventName === 'error') {
          receivedTerminal = true;
          callbacks.onError(parsed.error || 'Stream error occurred.');
        }
      }
    }
  } catch (err) {
    if (abortSignal.aborted) return;
    if (!receivedTerminal) {
      callbacks.onError(err instanceof Error ? err.message : 'Streaming connection interrupted.');
    }
  }
}
