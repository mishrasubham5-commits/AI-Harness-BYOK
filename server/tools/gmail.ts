import {
  getDecryptedGmailOAuthCredentials,
  markGmailOAuthStatus,
  saveGmailOAuthCredentials,
} from '../vault.ts';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export interface GmailProfileInfo {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  internalDateMs?: number;
  labelIds?: string[];
  snippet: string;
  bodyText: string;
  isUnread: boolean;
}

export interface SkippedEmailNotice {
  id: string;
  subject: string;
  from: string;
  date: string;
  reason: 'spam_or_trash' | 'otp_or_verification' | 'sensitive_security_code' | 'volume_cap' | 'empty_content';
  detail: string;
}

export interface Gmail24hFetchResult {
  eligibleEmails: GmailMessageSummary[];
  skippedEmails: SkippedEmailNotice[];
  totalFetched: number;
}

export interface GmailAccessDecision {
  allowed: boolean;
  mode: 'public_verified' | 'test_allowlist' | 'disabled';
  reason: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

export function isPublicGmailOAuthEnabled(): boolean {
  return process.env.ENABLE_PUBLIC_GMAIL_OAUTH?.trim().toLowerCase() === 'true';
}

export function getTestAllowlistedEmails(): string[] {
  return (process.env.GMAIL_TEST_USER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isOfflineOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
  );
}

export function isGmailLiveAccessAllowed(email?: string | null): GmailAccessDecision {
  if (isPublicGmailOAuthEnabled()) {
    return {
      allowed: true,
      mode: 'public_verified',
      reason: 'Public Gmail OAuth access is enabled.',
    };
  }

  const normalized = email?.trim().toLowerCase() || '';
  const allowlist = getTestAllowlistedEmails();
  if (normalized && allowlist.includes(normalized)) {
    return {
      allowed: true,
      mode: 'test_allowlist',
      reason: 'Authorized OAuth test user allowlist access granted.',
    };
  }

  return {
    allowed: false,
    mode: 'disabled',
    reason:
      'Live public Gmail OAuth is disabled (ENABLE_PUBLIC_GMAIL_OAUTH=false) pending Google OAuth app verification and restricted-scope data-use approval. Use Explore Demo or authorize an allowlisted test account.',
  };
}

export function buildOfflineOAuthUrl(params: {
  state: string;
  redirectUri?: string;
  loginHint?: string;
}): string {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const redirectUri = params.redirectUri?.trim() || process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !redirectUri) {
    throw new Error(
      'Offline Google OAuth client credentials (GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_REDIRECT_URI) are not configured on the server.'
    );
  }

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GMAIL_READONLY_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('prompt', 'consent select_account');
  url.searchParams.set('state', params.state);
  if (params.loginHint?.trim()) {
    url.searchParams.set('login_hint', params.loginHint.trim());
  }
  return url.toString();
}

export async function exchangeGmailAuthCode(params: {
  code: string;
  redirectUri?: string;
}): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
  scope: string;
}> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri = params.redirectUri?.trim() || process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'Offline Google OAuth credentials (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI) are not configured.'
    );
  }

  const body = new URLSearchParams({
    code: params.code.trim(),
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Failed to exchange Google OAuth code.');
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAtMs: typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : undefined,
    scope: data.scope || GMAIL_READONLY_SCOPE,
  };
}

export async function refreshGmailAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
  scope: string;
}> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      'Cannot refresh Gmail OAuth token: GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not configured.'
    );
  }

  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || 'Gmail OAuth refresh token expired or was revoked. Please reconnect Gmail.'
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAtMs: typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : undefined,
    scope: data.scope || GMAIL_READONLY_SCOPE,
  };
}

export async function revokeGmailToken(token: string): Promise<void> {
  if (!token.trim()) return;
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token.trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Best-effort revocation at Google OAuth endpoint
  }
}

export async function resolveValidGmailAccessToken(
  uid: string,
  headerAccessToken?: string,
  userEmail?: string | null
): Promise<{ accessToken: string | null; email: string; refreshedEnvelope?: unknown; blockReason?: string }> {
  const stored = getDecryptedGmailOAuthCredentials(uid);
  const targetEmail = stored?.email || userEmail || '';
  const decision = isGmailLiveAccessAllowed(targetEmail);
  if (!decision.allowed) {
    return {
      accessToken: null,
      email: targetEmail,
      blockReason: decision.reason,
    };
  }

  // Prefer fresh in-memory header token if passed on the live request
  if (headerAccessToken?.trim()) {
    return { accessToken: headerAccessToken.trim(), email: targetEmail };
  }

  if (!stored) {
    return { accessToken: null, email: '' };
  }

  const isExpiredOrSoon =
    typeof stored.expiresAtMs === 'number' ? stored.expiresAtMs - Date.now() < 90_000 : false;

  if (!isExpiredOrSoon && stored.accessToken) {
    return { accessToken: stored.accessToken, email: stored.email };
  }

  if (stored.refreshToken && isOfflineOAuthConfigured()) {
    try {
      const refreshed = await refreshGmailAccessToken(stored.refreshToken);
      const saved = saveGmailOAuthCredentials(uid, {
        email: stored.email,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken || stored.refreshToken,
        expiresAtMs: refreshed.expiresAtMs,
        scope: refreshed.scope,
        hasOfflineAccess: true,
      });
      return {
        accessToken: refreshed.accessToken,
        email: stored.email,
        refreshedEnvelope: saved.encryptedEnvelope,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OAuth token refresh failed.';
      markGmailOAuthStatus(uid, 'invalid', msg);
      throw new Error(msg);
    }
  }

  if (stored.accessToken && !isExpiredOrSoon) {
    return { accessToken: stored.accessToken, email: stored.email };
  }

  return {
    accessToken: null,
    email: stored.email,
    blockReason:
      'Your Gmail OAuth session token expired and no offline refresh token is configured. Reconnect Gmail via Google OAuth.',
  };
}

function decodeBase64Url(data: string): string {
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function extractPlainText(part?: GmailPayloadPart): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return decodeBase64Url(part.body.data);
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const text = extractPlainText(child);
      if (text) return text;
    }
  }
  if (part.body?.data && (!part.mimeType || part.mimeType.startsWith('text/'))) {
    return decodeBase64Url(part.body.data).replace(/<[^>]+>/g, ' ');
  }
  return '';
}

function getHeader(headers: Array<{ name?: string; value?: string }> | undefined, target: string): string {
  if (!Array.isArray(headers)) return '';
  const found = headers.find((h) => h.name?.toLowerCase() === target.toLowerCase());
  return found?.value?.trim() || '';
}

export async function fetchGmailProfile(accessToken: string): Promise<GmailProfileInfo> {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Gmail OAuth token expired or missing read-only permission. Please reconnect Gmail.');
  }
  if (!res.ok) {
    throw new Error(`Gmail profile lookup failed (HTTP ${res.status}).`);
  }

  return (await res.json()) as GmailProfileInfo;
}

export async function searchGmailMessages(
  accessToken: string,
  query: string,
  maxResults = 6
): Promise<GmailMessageSummary[]> {
  const cleanQuery = query.trim().slice(0, 250);
  const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  url.searchParams.set('maxResults', String(Math.min(Math.max(maxResults, 1), 15)));
  if (cleanQuery) {
    url.searchParams.set('q', cleanQuery);
  }

  const listRes = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (listRes.status === 401 || listRes.status === 403) {
    throw new Error('Gmail OAuth authorization expired or insufficient read-only scope. Please reconnect Gmail in Connected Apps.');
  }
  if (!listRes.ok) {
    throw new Error(`Gmail search failed (HTTP ${listRes.status}).`);
  }

  const listData = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const refs = listData.messages ?? [];
  if (refs.length === 0) {
    return [];
  }

  const details: Array<GmailMessageSummary | null> = await Promise.all(
    refs.slice(0, Math.min(maxResults, 15)).map(async (ref): Promise<GmailMessageSummary | null> => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=full`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (!msgRes.ok) return null;
      const msgData = (await msgRes.json()) as {
        id: string;
        threadId: string;
        internalDate?: string;
        snippet?: string;
        labelIds?: string[];
        payload?: GmailPayloadPart & { headers?: Array<{ name?: string; value?: string }> };
      };

      const headers = msgData.payload?.headers;
      const rawBody = extractPlainText(msgData.payload)
        .replace(/\r?\n{3,}/g, '\n\n')
        .trim();

      return {
        id: msgData.id,
        threadId: msgData.threadId,
        subject: getHeader(headers, 'Subject') || '(No Subject)',
        from: getHeader(headers, 'From') || 'Unknown Sender',
        date: getHeader(headers, 'Date') || '',
        internalDateMs: msgData.internalDate ? Number(msgData.internalDate) : undefined,
        labelIds: Array.isArray(msgData.labelIds) ? msgData.labelIds : [],
        snippet: (msgData.snippet || '').trim(),
        bodyText: rawBody.slice(0, 1500),
        isUnread: Array.isArray(msgData.labelIds) && msgData.labelIds.includes('UNREAD'),
      };
    })
  );

  return details.filter((d): d is GmailMessageSummary => d !== null);
}

// --- 24h Daily Brief Filtering, OTP/Spam Exclusion & PII Redaction ---
const OTP_SUBJECT_OR_BODY_REGEX =
  /\b(otp|one[- ]time\s+(?:password|passcode|pin|code)|verification\s+code|2fa|two[- ]factor|mfa\s+code|auth(?:entication)?\s+code|login\s+code|security\s+code|passcode\s+is|confirm\s+your\s+email\s+code|your\s+code\s+is)\b/i;

const PASSWORD_RESET_REGEX =
  /\b(reset\s+your\s+password|password\s+reset\s+link|magic\s+sign[- ]?in\s+link|one[- ]click\s+login)\b/i;

export function redactSensitiveFields(text: string): string {
  return text
    // Mask 13-19 digit card/account sequences preserving only last 4 digits
    .replace(/\b(?:\d[ -]?){12,15}(\d{4})\b/g, '••••-••••-••••-$1')
    // Mask explicit CVV / PIN labels
    .replace(/\b(cvv|cvc|security\s+pin|atm\s+pin)\s*[:#]?\s*\d{3,6}\b/gi, '$1: [REDACTED]')
    // Mask Bearer / token strings if leaked in transactional emails
    .replace(/\b(bearer|token|secret|api[_-]?key)\s*[:=]\s*[A-Za-z0-9._\-]{16,}/gi, '$1: [REDACTED]')
    .trim();
}

export function classifyEmailExclusion(email: GmailMessageSummary): SkippedEmailNotice | null {
  const labels = (email.labelIds || []).map((l) => l.toUpperCase());
  if (labels.includes('SPAM') || labels.includes('TRASH') || labels.includes('DRAFT')) {
    return {
      id: email.id,
      subject: email.subject || '(No Subject)',
      from: email.from || 'Unknown Sender',
      date: email.date || '',
      reason: 'spam_or_trash',
      detail: 'Excluded Spam, Trash, or Draft folder message.',
    };
  }

  const combinedText = `${email.subject}\n${email.snippet}\n${email.bodyText.slice(0, 600)}`;
  if (OTP_SUBJECT_OR_BODY_REGEX.test(combinedText)) {
    return {
      id: email.id,
      subject: email.subject || '(Redacted Verification Email)',
      from: email.from || 'Unknown Sender',
      date: email.date || '',
      reason: 'otp_or_verification',
      detail: 'Excluded one-time passcode (OTP) or 2FA verification email.',
    };
  }

  if (PASSWORD_RESET_REGEX.test(combinedText)) {
    return {
      id: email.id,
      subject: email.subject || '(Redacted Security Email)',
      from: email.from || 'Unknown Sender',
      date: email.date || '',
      reason: 'sensitive_security_code',
      detail: 'Excluded sensitive password reset / magic login link email.',
    };
  }

  if (!email.subject?.trim() && !email.snippet?.trim() && !email.bodyText?.trim()) {
    return {
      id: email.id,
      subject: '(Empty Email)',
      from: email.from || 'Unknown Sender',
      date: email.date || '',
      reason: 'empty_content',
      detail: 'Skipped empty email without subject or body text.',
    };
  }

  return null;
}

export function filterAndSanitize24hEmails(
  rawEmails: GmailMessageSummary[],
  maxEligible = 30
): Gmail24hFetchResult {
  const eligibleEmails: GmailMessageSummary[] = [];
  const skippedEmails: SkippedEmailNotice[] = [];
  const cap = Math.min(Math.max(maxEligible, 1), 40);

  for (const email of rawEmails) {
    const excluded = classifyEmailExclusion(email);
    if (excluded) {
      skippedEmails.push(excluded);
      continue;
    }

    if (eligibleEmails.length >= cap) {
      skippedEmails.push({
        id: email.id,
        subject: email.subject || '(No Subject)',
        from: email.from || 'Unknown Sender',
        date: email.date || '',
        reason: 'volume_cap',
        detail: `Skipped beyond bounded daily analysis cap (${cap} emails).`,
      });
      continue;
    }

    eligibleEmails.push({
      ...email,
      snippet: redactSensitiveFields(email.snippet || '').slice(0, 280),
      bodyText: redactSensitiveFields(email.bodyText || '').slice(0, 1200),
    });
  }

  return {
    eligibleEmails,
    skippedEmails,
    totalFetched: rawEmails.length,
  };
}

export async function fetchRecent24hEmails(
  accessToken: string,
  options?: { maxFetch?: number; maxEligible?: number; lookbackHours?: number }
): Promise<Gmail24hFetchResult> {
  const lookbackHours = options?.lookbackHours ?? 24;
  const afterEpochSec = Math.floor((Date.now() - lookbackHours * 3600 * 1000) / 1000);
  const maxFetch = Math.min(Math.max(options?.maxFetch ?? 45, 1), 50);
  const maxEligible = Math.min(Math.max(options?.maxEligible ?? 30, 1), 40);

  const query = `after:${afterEpochSec} -in:spam -in:trash`;
  const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  url.searchParams.set('maxResults', String(maxFetch));
  url.searchParams.set('q', query);

  const listRes = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(12_000),
  });

  if (listRes.status === 401 || listRes.status === 403) {
    throw new Error('Gmail OAuth authorization expired or missing gmail.readonly scope. Please reconnect Gmail.');
  }
  if (!listRes.ok) {
    throw new Error(`Gmail 24h inbox query failed (HTTP ${listRes.status}).`);
  }

  const listData = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const refs = listData.messages ?? [];
  if (refs.length === 0) {
    return { eligibleEmails: [], skippedEmails: [], totalFetched: 0 };
  }

  // Fetch details in bounded batches of 10 to avoid Gmail rate spikes
  const rawEmails: GmailMessageSummary[] = [];
  for (let i = 0; i < refs.length; i += 10) {
    const batch = refs.slice(i, i + 10);
    const details = await Promise.all(
      batch.map(async (ref) => {
        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=full`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (!msgRes.ok) return null;
        const msgData = (await msgRes.json()) as {
          id: string;
          threadId: string;
          internalDate?: string;
          snippet?: string;
          labelIds?: string[];
          payload?: GmailPayloadPart & { headers?: Array<{ name?: string; value?: string }> };
        };

        const headers = msgData.payload?.headers;
        const rawBody = extractPlainText(msgData.payload)
          .replace(/\r?\n{3,}/g, '\n\n')
          .trim();

        return {
          id: msgData.id,
          threadId: msgData.threadId,
          subject: getHeader(headers, 'Subject') || '(No Subject)',
          from: getHeader(headers, 'From') || 'Unknown Sender',
          date: getHeader(headers, 'Date') || '',
          internalDateMs: msgData.internalDate ? Number(msgData.internalDate) : undefined,
          labelIds: Array.isArray(msgData.labelIds) ? msgData.labelIds : [],
          snippet: (msgData.snippet || '').trim(),
          bodyText: rawBody.slice(0, 1400),
          isUnread: Array.isArray(msgData.labelIds) && msgData.labelIds.includes('UNREAD'),
        } satisfies GmailMessageSummary;
      })
    );
    for (const item of details) {
      if (item) rawEmails.push(item);
    }
  }

  return filterAndSanitize24hEmails(rawEmails, maxEligible);
}
