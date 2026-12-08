import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import multer from 'multer';
import { requireAuth, type AuthenticatedRequest } from './server/auth.ts';
import { getDefaultModelsForProvider, type ProviderId } from './server/config/models.ts';
import { anthropicAdapter } from './server/providers/anthropic.ts';
import { geminiAdapter } from './server/providers/gemini.ts';
import { openaiAdapter } from './server/providers/openai.ts';
import type { LLMProviderAdapter } from './server/providers/types.ts';
import { createRateLimiter } from './server/rateLimit.ts';
import { chunkSections } from './server/rag/chunker.ts';
import { MAX_UPLOAD_BYTES, saveAndExtractDocument } from './server/rag/extractor.ts';
import {
  cleanupTemporaryDocuments,
  hydrateDocumentChunks,
  indexDocumentChunks,
  removeDocumentVectors,
  type DocumentScope,
  type VectorChunkRecord,
} from './server/rag/vectorStore.ts';
import {
  claimBriefJob,
  finishBriefJob,
  getBriefSchedule,
  getLocalDateAndTime,
  runDueDailyBriefs,
  upsertBriefSchedule,
} from './server/services/briefScheduler.ts';
import {
  generateAndPersistDailyBrief,
  getSavedDailyBrief,
  listSavedDailyBriefs,
} from './server/services/dailyBrief.ts';
import {
  buildOfflineOAuthUrl,
  exchangeGmailAuthCode,
  fetchGmailProfile,
  fetchRecent24hEmails,
  GMAIL_READONLY_SCOPE,
  isGmailLiveAccessAllowed,
  isOfflineOAuthConfigured,
  isPublicGmailOAuthEnabled,
  resolveValidGmailAccessToken,
  revokeGmailToken,
  searchGmailMessages,
} from './server/tools/gmail.ts';
import { orchestrateChat, type WebSearchMode } from './server/tools/orchestrator.ts';
import { isTavilyConfigured, validateTavilyKey } from './server/tools/tavily.ts';
import {
  deleteCredential,
  deleteGmailOAuthCredentials,
  getAllPublicStatuses,
  getDecryptedCredential,
  getDecryptedGmailOAuthCredentials,
  getGmailOAuthStatus,
  hydrateEncryptedEnvelopes,
  isEnvEncryptionSecretConfigured,
  isPersistentSecretConfigured,
  saveCredential,
  saveGmailOAuthCredentials,
  updateCredentialStatus,
  type EncryptedEnvelope,
  type VaultKeyId,
} from './server/vault.ts';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  if (!IS_PRODUCTION && process.env.DEFAULT_APP_PORT) {
    const devPort = Number(process.env.DEFAULT_APP_PORT);
    if (Number.isFinite(devPort) && devPort > 0) return devPort;
  }
  return Number(process.env.PORT || 3000);
}

const PORT = resolvePort();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Upload middleware (in-memory buffer validated by magic bytes + size limit before saving privately)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

// Rate limiters
const chatLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  message: 'Too many chat requests in a short window. Please wait a moment and try again.',
});
const keyLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  message: 'Too many API key validation requests. Please wait a minute.',
});
const uploadLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  message: 'Too many document uploads in a short window. Please wait a minute.',
});

function isValidProvider(p: unknown): p is ProviderId {
  return p === 'gemini' || p === 'openai' || p === 'anthropic';
}

function isValidVaultKeyId(p: unknown): p is VaultKeyId {
  return p === 'gemini' || p === 'openai' || p === 'anthropic' || p === 'tavily';
}

function getAdapter(provider: ProviderId): LLMProviderAdapter {
  if (provider === 'gemini') return geminiAdapter;
  if (provider === 'openai') return openaiAdapter;
  return anthropicAdapter;
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Workspace environment capability status (never reveals secrets)
app.get('/api/config/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const tavilyCred = getDecryptedCredential(uid, 'tavily');
  const accessDecision = isGmailLiveAccessAllowed(req.authUser!.email);
  res.json({
    tavilyConfigured: isTavilyConfigured(tavilyCred.apiKey),
    persistentEncryptionSecret: isPersistentSecretConfigured(),
    envEncryptionSecretConfigured: isEnvEncryptionSecretConfigured(),
    gmailConfigured: accessDecision.allowed,
    gmailStatus: accessDecision.mode,
    gmailPublicOAuthEnabled: isPublicGmailOAuthEnabled(),
    gmailLiveAccessAllowed: accessDecision.allowed,
    gmailAccessReason: accessDecision.reason,
    offlineOAuthConfigured: isOfflineOAuthConfigured(),
    schedulerConfigured: Boolean(process.env.SCHEDULER_SECRET?.trim()),
  });
});

// Rehydrate server vault from authenticated user's encrypted envelopes stored in Firestore
app.post('/api/credentials/hydrate', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const body = req.body as { envelopes?: unknown };
  const envelopes = Array.isArray(body.envelopes) ? (body.envelopes as EncryptedEnvelope[]).slice(0, 10) : [];
  const result = hydrateEncryptedEnvelopes(uid, envelopes);
  res.json({
    restored: result.restored,
    invalid: result.invalid,
    statuses: getAllPublicStatuses(uid),
    gmailStatus: getGmailOAuthStatus(uid),
  });
});

// BYOK API Key Management (non-secret status only)
app.get('/api/keys/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const statuses = getAllPublicStatuses(uid);
  res.json({ statuses });
});

app.post('/api/keys', requireAuth, keyLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const { provider, apiKey } = req.body as { provider?: unknown; apiKey?: unknown };

    if (!isValidVaultKeyId(provider)) {
      res.status(400).json({ error: 'Invalid provider. Expected "openai", "gemini", "anthropic", or "tavily".' });
      return;
    }
    if (typeof apiKey !== 'string' || apiKey.trim().length < 8 || apiKey.trim().length > 300) {
      res.status(400).json({ error: 'Please enter a valid API key.' });
      return;
    }

    const trimmedKey = apiKey.trim();
    if (provider === 'tavily') {
      const validation = await validateTavilyKey(trimmedKey);
      if (!validation.valid) {
        const saved = saveCredential(uid, 'tavily', trimmedKey, 'invalid', validation.error || 'Invalid Tavily API key.');
        res.status(400).json({ error: validation.error || 'Tavily key validation failed.', status: saved, models: [] });
        return;
      }
      const saved = saveCredential(uid, 'tavily', trimmedKey, 'connected', '');
      res.json({ status: saved, models: [] });
      return;
    }

    const adapter = getAdapter(provider);
    const validation = await adapter.validateKey(trimmedKey);

    if (!validation.valid) {
      const saved = saveCredential(uid, provider, trimmedKey, 'invalid', validation.error || 'Invalid API key.');
      res.status(400).json({
        error: validation.error || 'API key validation failed.',
        status: saved,
        models: validation.models,
      });
      return;
    }

    const saved = saveCredential(uid, provider, trimmedKey, 'connected', '');
    res.json({
      status: saved,
      models: validation.models,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to store API key.' });
  }
});

app.post('/api/keys/:provider/validate', requireAuth, keyLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const provider = req.params.provider;
    if (!isValidVaultKeyId(provider)) {
      res.status(400).json({ error: 'Invalid provider.' });
      return;
    }

    const { apiKey, status } = getDecryptedCredential(uid, provider);
    if (!apiKey) {
      res.status(400).json({
        error: status.errorMessage || 'No stored key to validate.',
        status,
      });
      return;
    }

    if (provider === 'tavily') {
      const validation = await validateTavilyKey(apiKey);
      const updated = updateCredentialStatus(
        uid,
        'tavily',
        validation.valid ? 'connected' : 'invalid',
        validation.valid ? '' : validation.error || 'Validation failed.'
      );
      if (!validation.valid) {
        res.status(400).json({ error: validation.error || 'Stored Tavily key failed validation.', status: updated ?? status, models: [] });
        return;
      }
      res.json({ status: updated ?? status, models: [] });
      return;
    }

    const adapter = getAdapter(provider);
    const validation = await adapter.validateKey(apiKey);
    const updated = updateCredentialStatus(
      uid,
      provider,
      validation.valid ? 'connected' : 'invalid',
      validation.valid ? '' : validation.error || 'Validation failed.'
    );

    if (!validation.valid) {
      res.status(400).json({
        error: validation.error || 'Stored key failed validation.',
        status: updated ?? status,
        models: validation.models,
      });
      return;
    }

    res.json({
      status: updated ?? status,
      models: validation.models,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Validation request failed.' });
  }
});

app.delete('/api/keys/:provider', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const provider = req.params.provider;
  if (!isValidVaultKeyId(provider)) {
    res.status(400).json({ error: 'Invalid provider.' });
    return;
  }
  const status = deleteCredential(uid, provider);
  res.json({ status });
});

// Gmail Compliant Read-Only Google OAuth Status, Connect/Exchange, Disconnect & Inbox Preview
app.get('/api/gmail/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  res.json(getGmailOAuthStatus(uid));
});

app.get('/api/gmail/oauth/auth-url', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const decision = isGmailLiveAccessAllowed(req.authUser!.email);
    if (!decision.allowed) {
      res.status(403).json({ error: decision.reason });
      return;
    }
    const redirectUri = typeof req.query.redirectUri === 'string' ? req.query.redirectUri : undefined;
    const state = crypto.randomBytes(16).toString('hex');
    const url = buildOfflineOAuthUrl({
      state,
      redirectUri,
      loginHint: req.authUser!.email,
    });
    res.json({ url, state, scope: GMAIL_READONLY_SCOPE });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to construct OAuth authorization URL.' });
  }
});

// Store verified OAuth session token encrypted server-side (used by client popup OAuth flow)
app.post('/api/gmail/oauth/connect', requireAuth, keyLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const { accessToken, emailHint } = req.body as { accessToken?: unknown; emailHint?: unknown };
    if (typeof accessToken !== 'string' || accessToken.trim().length < 20 || accessToken.trim().length > 4096) {
      res.status(400).json({ error: 'A valid Gmail OAuth access token is required.' });
      return;
    }

    const profile = await fetchGmailProfile(accessToken.trim());
    const resolvedEmail = (profile.emailAddress || (typeof emailHint === 'string' ? emailHint : req.authUser!.email) || '')
      .trim()
      .toLowerCase();

    const decision = isGmailLiveAccessAllowed(resolvedEmail || req.authUser!.email);
    if (!decision.allowed) {
      res.status(403).json({ error: decision.reason });
      return;
    }

    const saved = saveGmailOAuthCredentials(uid, {
      email: resolvedEmail,
      accessToken: accessToken.trim(),
      expiresAtMs: Date.now() + 50 * 60 * 1000,
      scope: GMAIL_READONLY_SCOPE,
      hasOfflineAccess: false,
    });
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to verify Gmail OAuth token.' });
  }
});

// Exchange OAuth authorization code for offline refresh + access tokens when server OAuth client is configured
app.post('/api/gmail/oauth/exchange', requireAuth, keyLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const { code, redirectUri } = req.body as { code?: unknown; redirectUri?: unknown };
    if (typeof code !== 'string' || code.trim().length < 10) {
      res.status(400).json({ error: 'A valid OAuth authorization code is required.' });
      return;
    }

    const exchanged = await exchangeGmailAuthCode({
      code: code.trim(),
      redirectUri: typeof redirectUri === 'string' ? redirectUri : undefined,
    });
    const profile = await fetchGmailProfile(exchanged.accessToken);
    const resolvedEmail = (profile.emailAddress || req.authUser!.email || '').trim().toLowerCase();

    const decision = isGmailLiveAccessAllowed(resolvedEmail);
    if (!decision.allowed) {
      await revokeGmailToken(exchanged.accessToken);
      res.status(403).json({ error: decision.reason });
      return;
    }

    const saved = saveGmailOAuthCredentials(uid, {
      email: resolvedEmail,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken,
      expiresAtMs: exchanged.expiresAtMs,
      scope: exchanged.scope,
      hasOfflineAccess: Boolean(exchanged.refreshToken),
    });
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to exchange Gmail OAuth code.' });
  }
});

app.delete('/api/gmail', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const existing = getDecryptedGmailOAuthCredentials(uid);
  const headerToken = req.header('X-Gmail-Access-Token')?.trim();
  if (existing?.refreshToken) {
    await revokeGmailToken(existing.refreshToken);
  } else if (existing?.accessToken) {
    await revokeGmailToken(existing.accessToken);
  }
  if (headerToken) {
    await revokeGmailToken(headerToken);
  }
  const status = deleteGmailOAuthCredentials(uid);
  res.json(status);
});

// Gmail Read-Only Inbox Preview (OAuth only, feature-flag gated, refreshes automatically if offline token exists)
app.get('/api/gmail/recent', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const queryStr = typeof req.query.q === 'string' ? req.query.q : 'in:inbox';
    const headerToken = req.header('X-Gmail-Access-Token')?.trim();

    const resolved = await resolveValidGmailAccessToken(uid, headerToken, req.authUser!.email);
    if (!resolved.accessToken) {
      res.status(resolved.blockReason ? 403 : 401).json({
        error:
          resolved.blockReason ||
          'Gmail is not connected. Authorize read-only Gmail access via Google OAuth in Connected Apps.',
      });
      return;
    }

    const [profile, messages] = await Promise.all([
      fetchGmailProfile(resolved.accessToken),
      searchGmailMessages(resolved.accessToken, queryStr, 6),
    ]);
    res.json({ profile, messages });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch Gmail messages.';
    res.status(400).json({ error: msg });
  }
});

// Model listing per provider (uses user's connected key when available, falls back to configured defaults)
app.get('/api/models', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const geminiCred = getDecryptedCredential(uid, 'gemini');
  const openaiCred = getDecryptedCredential(uid, 'openai');
  const anthropicCred = getDecryptedCredential(uid, 'anthropic');

  let geminiModels = getDefaultModelsForProvider('gemini');
  let openaiModels = getDefaultModelsForProvider('openai');
  let anthropicModels = getDefaultModelsForProvider('anthropic');

  if (geminiCred.apiKey && geminiCred.status.status === 'connected') {
    try {
      geminiModels = await geminiAdapter.listModels(geminiCred.apiKey);
    } catch {
      // Keep configured defaults on transient failure
    }
  }

  if (openaiCred.apiKey && openaiCred.status.status === 'connected') {
    try {
      openaiModels = await openaiAdapter.listModels(openaiCred.apiKey);
    } catch {
      // Keep configured defaults on transient failure
    }
  }

  if (anthropicCred.apiKey && anthropicCred.status.status === 'connected') {
    try {
      anthropicModels = await anthropicAdapter.listModels(anthropicCred.apiKey);
    } catch {
      // Keep configured defaults on transient failure
    }
  }

  res.json({
    gemini: geminiModels,
    openai: openaiModels,
    anthropic: anthropicModels,
  });
});

// Document upload & RAG indexing (PDF, DOCX, TXT) — wrapped upload middleware ensures JSON on every error path
app.post('/api/documents/upload', requireAuth, uploadLimiter, async (req: AuthenticatedRequest, res) => {
  const startedAt = Date.now();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  try {
    await new Promise<void>((resolve, reject) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (uploadErr) {
    if (uploadErr instanceof multer.MulterError) {
      const msg =
        uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'File exceeds the 20 MB maximum upload limit.'
          : `Upload failed: ${uploadErr.message}`;
      res.status(400).json({ error: msg });
      return;
    }
    const msg = uploadErr instanceof Error ? uploadErr.message : 'Invalid multipart file upload.';
    res.status(400).json({ error: msg });
    return;
  }

  try {
    const uid = req.authUser!.uid;
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file provided.' });
      return;
    }

    const documentId = req.body.documentId;
    const scope = req.body.scope as DocumentScope;
    const conversationId = typeof req.body.conversationId === 'string' ? req.body.conversationId : '';

    if (!isValidId(documentId)) {
      res.status(400).json({ error: 'Invalid documentId.' });
      return;
    }
    if (scope !== 'temporary' && scope !== 'permanent') {
      res.status(400).json({ error: 'Invalid document scope.' });
      return;
    }
    if (scope === 'temporary' && !isValidId(conversationId)) {
      res.status(400).json({ error: 'A valid conversationId is required for temporary documents.' });
      return;
    }

    // Optional user keys for semantic embeddings / scanned PDF OCR (never mandatory; keyword indexing always works)
    const { apiKey: geminiRawKey, status: geminiStatus } = getDecryptedCredential(uid, 'gemini');
    const { apiKey: openaiRawKey, status: openaiStatus } = getDecryptedCredential(uid, 'openai');
    const geminiApiKey = geminiRawKey && geminiStatus.status === 'connected' ? geminiRawKey : null;
    const openaiApiKey = openaiRawKey && openaiStatus.status === 'connected' ? openaiRawKey : null;

    const extracted = await saveAndExtractDocument({
      uid,
      docId: documentId,
      originalName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
      geminiApiKey,
    });

    const chunks = chunkSections(extracted.sections);
    if (chunks.length === 0) {
      await removeDocumentVectors(uid, documentId);
      res.status(400).json({ error: 'No text chunks could be extracted from this document.' });
      return;
    }

    const indexed = await indexDocumentChunks({
      uid,
      geminiApiKey,
      openaiApiKey,
      documentId,
      documentName: file.originalname.slice(0, 255),
      scope,
      conversationId,
      chunks,
    });

    res.json({
      documentId,
      name: file.originalname.slice(0, 255),
      fileType: extracted.fileType,
      sizeBytes: file.size,
      pageCount: extracted.pageCount,
      chunkCount: indexed.chunkCount,
      indexMode: indexed.indexMode,
      storagePath: extracted.storedPath,
      chunks: indexed.records.map((r) => ({
        chunkId: r.chunkId,
        documentId: r.documentId,
        documentName: r.documentName,
        scope: r.scope,
        conversationId: r.conversationId,
        pageOrSection: r.pageOrSection,
        text: r.text,
        embedding: r.embedding,
        embeddingProvider: r.embeddingProvider ?? 'lexical',
        createdAt: r.createdAt,
      })),
      scope,
      conversationId,
      status: 'indexed',
      latencyMs: Date.now() - startedAt,
      executedAtIso: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Document processing failed.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/documents/hydrate', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const body = req.body as { chunks?: unknown };
  const rawChunks = Array.isArray(body.chunks) ? (body.chunks as VectorChunkRecord[]).slice(0, 1200) : [];
  const stamped = rawChunks.map((c) => ({ ...c, ownerId: uid }));
  const added = hydrateDocumentChunks(uid, stamped);
  res.json({ hydrated: added });
});

app.delete('/api/documents/:documentId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const documentId = req.params.documentId;
  if (!isValidId(documentId)) {
    res.status(400).json({ error: 'Invalid documentId.' });
    return;
  }
  await removeDocumentVectors(uid, documentId);
  res.json({ ok: true });
});

app.post('/api/documents/cleanup', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const { conversationId } = req.body as { conversationId?: unknown };
  const targetConv = isValidId(conversationId) ? conversationId : undefined;
  const removedIds = await cleanupTemporaryDocuments(uid, targetConv);
  res.json({ removedIds });
});

// Central Streaming Chat Endpoint (SSE)
app.post('/api/chat', requireAuth, chatLimiter, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const body = req.body as {
    conversationId?: unknown;
    provider?: unknown;
    model?: unknown;
    messages?: unknown;
    priorSummary?: unknown;
    summaryUpToMessageCount?: unknown;
    webSearchMode?: unknown;
    gmailToolRequested?: unknown;
    attachedDocumentIds?: unknown;
    customInstructions?: Record<string, unknown>;
  };

  if (!isValidId(body.conversationId)) {
    res.status(400).json({ error: 'Invalid conversationId.' });
    return;
  }
  if (!isValidProvider(body.provider)) {
    res.status(400).json({ error: 'Invalid provider.' });
    return;
  }
  if (typeof body.model !== 'string' || body.model.trim().length === 0 || body.model.length > 100) {
    res.status(400).json({ error: 'Invalid model identifier.' });
    return;
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 100) {
    res.status(400).json({ error: 'Conversation messages must be a non-empty array.' });
    return;
  }

  const sanitizedMessages = body.messages
    .filter(
      (m): m is { role: 'user' | 'assistant'; content: string } =>
        Boolean(m) &&
        typeof m === 'object' &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.length <= 100_000
    )
    .map((m) => ({ role: m.role, content: m.content }));

  if (sanitizedMessages.length === 0) {
    res.status(400).json({ error: 'No valid messages supplied.' });
    return;
  }

  const webSearchMode: WebSearchMode =
    body.webSearchMode === 'on' || body.webSearchMode === 'off' ? body.webSearchMode : 'auto';

  const attachedDocumentIds = Array.isArray(body.attachedDocumentIds)
    ? body.attachedDocumentIds.filter((id): id is string => isValidId(id)).slice(0, 10)
    : [];

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  const emit = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const gmailAccessToken = req.header('X-Gmail-Access-Token')?.trim() || undefined;
    await orchestrateChat({
      uid,
      userEmail: req.authUser!.email,
      conversationId: body.conversationId,
      provider: body.provider,
      model: body.model.trim(),
      messages: sanitizedMessages,
      priorSummary: typeof body.priorSummary === 'string' ? body.priorSummary : '',
      summaryUpToMessageCount:
        typeof body.summaryUpToMessageCount === 'number' ? body.summaryUpToMessageCount : 0,
      webSearchMode,
      gmailToolRequested: Boolean(body.gmailToolRequested),
      gmailAccessToken,
      attachedDocumentIds,
      customInstructions: body.customInstructions,
      abortSignal: abortController.signal,
      emit,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'An unexpected error occurred while generating a response.';
    emit('error', { error: message });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// --- Daily Brief History, On-Demand Single-Day Generation, Schedule & Cloud Scheduler Webhook ---
app.get('/api/briefs', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const briefs = listSavedDailyBriefs(uid, 30);
  res.json({ briefs });
});

app.get('/api/briefs/schedule/config', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const tzHint = typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC';
  const schedule = getBriefSchedule(uid, req.authUser!.email, tzHint);
  res.json({ schedule });
});

app.put('/api/briefs/schedule/config', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const body = req.body as {
      enabled?: unknown;
      timeHHMM?: unknown;
      timezone?: unknown;
      recurringConsent?: unknown;
      defaultProvider?: unknown;
      defaultModel?: unknown;
    };

    const schedule = upsertBriefSchedule(uid, {
      userEmail: req.authUser!.email,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      timeHHMM: typeof body.timeHHMM === 'string' ? body.timeHHMM : undefined,
      timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      recurringConsent: typeof body.recurringConsent === 'boolean' ? body.recurringConsent : undefined,
      defaultProvider: isValidProvider(body.defaultProvider) ? body.defaultProvider : undefined,
      defaultModel: typeof body.defaultModel === 'string' ? body.defaultModel.slice(0, 100) : undefined,
    });
    res.json({ schedule });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update Daily Brief schedule.' });
  }
});

app.get('/api/briefs/:briefDate', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const briefDate = req.params.briefDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(briefDate)) {
    res.status(400).json({ error: 'Invalid briefDate format (expected YYYY-MM-DD).' });
    return;
  }
  const brief = getSavedDailyBrief(uid, briefDate);
  if (!brief) {
    res.status(404).json({ error: 'Daily Brief not found for the requested date.' });
    return;
  }
  res.json({ brief });
});

app.post('/api/briefs/generate', requireAuth, chatLimiter, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const body = req.body as {
    timezone?: unknown;
    provider?: unknown;
    model?: unknown;
  };
  const timezone = typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : 'UTC';
  const schedule = getBriefSchedule(uid, req.authUser!.email, timezone);
  const { dateStr } = getLocalDateAndTime(timezone);

  // Never regenerate an already-saved briefing for today
  const existing = getSavedDailyBrief(uid, dateStr);
  if (existing && (existing.status === 'ready' || existing.status === 'no_emails')) {
    res.json({ alreadyExisted: true, brief: existing });
    return;
  }

  const claim = claimBriefJob(uid, dateStr);
  if (!claim.acquired) {
    const fallback = getSavedDailyBrief(uid, dateStr);
    if (fallback) {
      res.json({ alreadyExisted: true, brief: fallback });
      return;
    }
    res.status(409).json({ error: 'A Daily Brief generation job is already in progress for today.' });
    return;
  }

  try {
    const provider: ProviderId = isValidProvider(body.provider) ? body.provider : schedule.defaultProvider;
    const model =
      typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 100) : schedule.defaultModel;

    const headerToken = req.header('X-Gmail-Access-Token')?.trim();
    const resolvedGmail = await resolveValidGmailAccessToken(uid, headerToken, req.authUser!.email);

    if (!resolvedGmail.accessToken) {
      throw new Error(
        resolvedGmail.blockReason ||
          'Gmail OAuth is not connected yet. Connect Gmail in Connected Apps before generating a Daily Brief.'
      );
    }

    const fetched = await fetchRecent24hEmails(resolvedGmail.accessToken, {
      lookbackHours: 24,
      maxFetch: 45,
      maxEligible: 30,
    });

    const outcome = await generateAndPersistDailyBrief({
      uid,
      briefDate: dateStr,
      timezone,
      provider,
      model,
      eligibleEmails: fetched.eligibleEmails,
      skippedEmails: fetched.skippedEmails,
    });

    finishBriefJob({
      uid,
      briefDate: dateStr,
      claimToken: claim.claimToken,
      outcome: outcome.brief.status === 'no_emails' ? 'no_emails' : 'ready',
    });

    res.json(outcome);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate Daily Brief.';
    finishBriefJob({
      uid,
      briefDate: dateStr,
      claimToken: claim.claimToken,
      outcome: 'failed',
      errorMessage: msg,
    });
    res.status(400).json({ error: msg });
  }
});

// Backend Cloud Scheduler / Firebase Scheduled Function webhook
app.post('/api/scheduler/daily-brief', async (req, res) => {
  const expectedSecret = process.env.SCHEDULER_SECRET?.trim();
  if (!expectedSecret) {
    res.status(503).json({
      error:
        'Scheduler webhook is disabled because SCHEDULER_SECRET is not configured in the server environment.',
    });
    return;
  }

  const authHeader = req.header('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const supplied = bearerToken || req.header('X-Scheduler-Secret')?.trim() || '';

  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Unauthorized scheduler invocation.' });
    return;
  }

  try {
    const summary = await runDueDailyBriefs({
      executeForUser: async (schedule, briefDate) => {
        const resolvedGmail = await resolveValidGmailAccessToken(
          schedule.uid,
          undefined,
          schedule.userEmail
        );
        if (!resolvedGmail.accessToken) {
          throw new Error(
            resolvedGmail.blockReason ||
              'Missing offline Gmail OAuth refresh token for scheduled Daily Brief.'
          );
        }
        const fetched = await fetchRecent24hEmails(resolvedGmail.accessToken, {
          lookbackHours: 24,
          maxFetch: 45,
          maxEligible: 30,
        });
        const result = await generateAndPersistDailyBrief({
          uid: schedule.uid,
          briefDate,
          timezone: schedule.timezone,
          provider: schedule.defaultProvider,
          model: schedule.defaultModel,
          eligibleEmails: fetched.eligibleEmails,
          skippedEmails: fetched.skippedEmails,
        });
        return result.brief.status === 'no_emails' ? 'no_emails' : 'ready';
      },
    });
    res.json({ ok: true, ...summary });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Scheduler run failed.' });
  }
});

// Guarantee JSON 404 for unknown /api/* routes (prevents HTML-as-JSON errors)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Multer & global API JSON error handler (never emit HTML on /api/* errors)
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'File exceeds the 20 MB maximum upload limit.' });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }
  if (req.path.startsWith('/api/')) {
    const message = err instanceof Error ? err.message : 'Internal server error.';
    res.status(500).json({ error: message });
    return;
  }
  next(err);
});

async function startServer() {
  if (!IS_PRODUCTION) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          ...(disableHmr ? { hmr: false, ws: false, watch: null } : {}),
        },
        appType: 'spa',
      })
    );

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BYOK AI Harness server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
