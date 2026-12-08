import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ProviderId } from './config/models.ts';

export type VaultKeyId = ProviderId | 'tavily';
export type InternalVaultSlot = VaultKeyId | 'gmail_oauth';
export type KeyStatusType = 'connected' | 'invalid' | 'disconnected';

export interface EncryptedEnvelope {
  provider: InternalVaultSlot;
  iv: string;
  authTag: string;
  ciphertext: string;
  keyHint: string;
  status: KeyStatusType;
  errorMessage: string;
  updatedAt: string;
}

export interface StoredCredentialRecord extends EncryptedEnvelope {
  uid: string;
}

export interface PublicCredentialStatus {
  provider: VaultKeyId;
  status: KeyStatusType;
  keyHint: string;
  errorMessage: string;
  updatedAt: string;
  encryptedEnvelope?: EncryptedEnvelope;
}

export interface GmailOAuthSecretPayload {
  email: string;
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
  scope: string;
  hasOfflineAccess: boolean;
}

export interface GmailOAuthPublicStatus {
  connected: boolean;
  email: string;
  authMethod: 'oauth' | 'none';
  hasOfflineRefresh: boolean;
  scopes: string[];
  errorMessage: string;
  updatedAt: string;
  encryptedEnvelope?: EncryptedEnvelope;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.resolve(DATA_DIR, 'vault.json');
const LOCAL_KEY_FILE = path.resolve(DATA_DIR, '.vault-master-key');

let cachedMasterKey: Buffer | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

/**
 * Resolves a persistent 256-bit AES-GCM master key:
 * 1. Uses process.env.BYOK_ENCRYPTION_SECRET when configured (recommended for Cloud Run).
 * 2. Otherwise persists a generated 32-byte master key in data/.vault-master-key (0o600)
 *    so server restarts never invalidate existing encrypted user credentials.
 */
function getMasterKey(): Buffer {
  const rawSecret = process.env.BYOK_ENCRYPTION_SECRET?.trim();
  if (rawSecret) {
    return crypto.createHash('sha256').update(rawSecret, 'utf8').digest();
  }

  if (cachedMasterKey) {
    return cachedMasterKey;
  }

  ensureDataDir();
  if (fs.existsSync(LOCAL_KEY_FILE)) {
    const existingHex = fs.readFileSync(LOCAL_KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(existingHex)) {
      cachedMasterKey = Buffer.from(existingHex, 'hex');
      return cachedMasterKey;
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(LOCAL_KEY_FILE, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  cachedMasterKey = generated;
  return cachedMasterKey;
}

export function isPersistentSecretConfigured(): boolean {
  return Boolean(process.env.BYOK_ENCRYPTION_SECRET?.trim()) || fs.existsSync(LOCAL_KEY_FILE);
}

export function isEnvEncryptionSecretConfigured(): boolean {
  return Boolean(process.env.BYOK_ENCRYPTION_SECRET?.trim());
}

function readVault(): Record<string, StoredCredentialRecord> {
  ensureDataDir();
  if (!fs.existsSync(VAULT_FILE)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(VAULT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, StoredCredentialRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeVault(vault: Record<string, StoredCredentialRecord>): void {
  ensureDataDir();
  const tmpFile = `${VAULT_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(vault, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, VAULT_FILE);
}

function recordKey(uid: string, provider: InternalVaultSlot): string {
  return `${uid}::${provider}`;
}

function buildKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `••••${trimmed.slice(-4)}`;
}

function toPublicEnvelope(record: StoredCredentialRecord): EncryptedEnvelope {
  return {
    provider: record.provider,
    iv: record.iv,
    authTag: record.authTag,
    ciphertext: record.ciphertext,
    keyHint: record.keyHint,
    status: record.status,
    errorMessage: record.errorMessage,
    updatedAt: record.updatedAt,
  };
}

function encryptSecret(plaintext: string): { iv: string; authTag: string; ciphertext: string } {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptSecret(record: Pick<StoredCredentialRecord, 'iv' | 'authTag' | 'ciphertext'>): string | null {
  try {
    const key = getMasterKey();
    const iv = Buffer.from(record.iv, 'base64');
    const authTag = Buffer.from(record.authTag, 'base64');
    const ciphertext = Buffer.from(record.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function saveCredential(
  uid: string,
  provider: VaultKeyId,
  apiKey: string,
  status: KeyStatusType,
  errorMessage = ''
): PublicCredentialStatus {
  const vault = readVault();
  const encrypted = encryptSecret(apiKey.trim());
  const now = new Date().toISOString();

  const record: StoredCredentialRecord = {
    uid,
    provider,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    ciphertext: encrypted.ciphertext,
    keyHint: buildKeyHint(apiKey),
    status,
    errorMessage,
    updatedAt: now,
  };

  vault[recordKey(uid, provider)] = record;
  writeVault(vault);

  return {
    provider,
    status,
    keyHint: record.keyHint,
    errorMessage: record.errorMessage,
    updatedAt: record.updatedAt,
    encryptedEnvelope: toPublicEnvelope(record),
  };
}

export function updateCredentialStatus(
  uid: string,
  provider: VaultKeyId,
  status: KeyStatusType,
  errorMessage = ''
): PublicCredentialStatus | null {
  const vault = readVault();
  const key = recordKey(uid, provider);
  const existing = vault[key];
  if (!existing) return null;

  existing.status = status;
  existing.errorMessage = errorMessage;
  existing.updatedAt = new Date().toISOString();
  vault[key] = existing;
  writeVault(vault);

  return {
    provider,
    status: existing.status,
    keyHint: existing.keyHint,
    errorMessage: existing.errorMessage,
    updatedAt: existing.updatedAt,
    encryptedEnvelope: toPublicEnvelope(existing),
  };
}

export function getDecryptedCredential(
  uid: string,
  provider: VaultKeyId
): { apiKey: string | null; status: PublicCredentialStatus } {
  const vault = readVault();
  const existing = vault[recordKey(uid, provider)];
  if (!existing) {
    return {
      apiKey: null,
      status: {
        provider,
        status: 'disconnected',
        keyHint: '',
        errorMessage: '',
        updatedAt: '',
      },
    };
  }

  const decrypted = decryptSecret(existing);
  if (!decrypted) {
    return {
      apiKey: null,
      status: {
        provider,
        status: 'invalid',
        keyHint: existing.keyHint,
        errorMessage: 'Stored credential could not be decrypted with the current server secret. Please re-enter your API key.',
        updatedAt: existing.updatedAt,
      },
    };
  }

  return {
    apiKey: decrypted,
    status: {
      provider,
      status: existing.status,
      keyHint: existing.keyHint,
      errorMessage: existing.errorMessage,
      updatedAt: existing.updatedAt,
    },
  };
}

export function getAllPublicStatuses(uid: string): Record<VaultKeyId, PublicCredentialStatus> {
  const vault = readVault();
  const providers: VaultKeyId[] = ['openai', 'gemini', 'anthropic', 'tavily'];
  const result = {} as Record<VaultKeyId, PublicCredentialStatus>;

  for (const provider of providers) {
    const existing = vault[recordKey(uid, provider)];
    if (!existing) {
      result[provider] = {
        provider,
        status: 'disconnected',
        keyHint: '',
        errorMessage: '',
        updatedAt: '',
      };
      continue;
    }

    const canDecrypt = decryptSecret(existing) !== null;
    result[provider] = {
      provider,
      status: canDecrypt ? existing.status : 'invalid',
      keyHint: existing.keyHint,
      errorMessage: canDecrypt
        ? existing.errorMessage
        : 'Server encryption key rotated. Please re-save your API key.',
      updatedAt: existing.updatedAt,
    };
  }

  return result;
}

export function deleteCredential(uid: string, provider: VaultKeyId): PublicCredentialStatus {
  const vault = readVault();
  delete vault[recordKey(uid, provider)];
  writeVault(vault);
  return {
    provider,
    status: 'disconnected',
    keyHint: '',
    errorMessage: '',
    updatedAt: new Date().toISOString(),
  };
}

// --- Encrypted Gmail OAuth Token Storage (Read-Only Scope) ---
export function saveGmailOAuthCredentials(
  uid: string,
  payload: GmailOAuthSecretPayload
): GmailOAuthPublicStatus {
  const vault = readVault();
  const cleanEmail = payload.email.trim().toLowerCase().slice(0, 320);
  const serialized: GmailOAuthSecretPayload = {
    email: cleanEmail,
    accessToken: payload.accessToken,
    ...(payload.refreshToken ? { refreshToken: payload.refreshToken } : {}),
    ...(typeof payload.expiresAtMs === 'number' ? { expiresAtMs: payload.expiresAtMs } : {}),
    scope: payload.scope || 'https://www.googleapis.com/auth/gmail.readonly',
    hasOfflineAccess: Boolean(payload.refreshToken || payload.hasOfflineAccess),
  };

  const encrypted = encryptSecret(JSON.stringify(serialized));
  const now = new Date().toISOString();

  const record: StoredCredentialRecord = {
    uid,
    provider: 'gmail_oauth',
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    ciphertext: encrypted.ciphertext,
    keyHint: cleanEmail,
    status: 'connected',
    errorMessage: '',
    updatedAt: now,
  };
  vault[recordKey(uid, 'gmail_oauth')] = record;
  // Clean up any legacy IMAP slot in local vault if present
  delete vault[`${uid}::gmail_imap`];
  writeVault(vault);

  return {
    connected: true,
    email: cleanEmail,
    authMethod: 'oauth',
    hasOfflineRefresh: serialized.hasOfflineAccess,
    scopes: serialized.scope.split(/\s+/).filter(Boolean),
    errorMessage: '',
    updatedAt: now,
    encryptedEnvelope: toPublicEnvelope(record),
  };
}

export function getGmailOAuthStatus(uid: string): GmailOAuthPublicStatus {
  const vault = readVault();
  const existing = vault[recordKey(uid, 'gmail_oauth')];
  if (!existing) {
    return {
      connected: false,
      email: '',
      authMethod: 'none',
      hasOfflineRefresh: false,
      scopes: [],
      errorMessage: '',
      updatedAt: '',
    };
  }
  const decrypted = decryptSecret(existing);
  if (!decrypted) {
    return {
      connected: false,
      email: existing.keyHint,
      authMethod: 'none',
      hasOfflineRefresh: false,
      scopes: [],
      errorMessage: 'Encryption key rotated. Please reconnect Gmail via Google OAuth.',
      updatedAt: existing.updatedAt,
    };
  }

  let hasOfflineRefresh = false;
  let scopes: string[] = ['https://www.googleapis.com/auth/gmail.readonly'];
  try {
    const parsed = JSON.parse(decrypted) as Partial<GmailOAuthSecretPayload>;
    hasOfflineRefresh = Boolean(parsed.refreshToken || parsed.hasOfflineAccess);
    if (typeof parsed.scope === 'string' && parsed.scope.trim()) {
      scopes = parsed.scope.split(/\s+/).filter(Boolean);
    }
  } catch {
    // Keep defaults
  }

  return {
    connected: existing.status === 'connected',
    email: existing.keyHint,
    authMethod: existing.status === 'connected' ? 'oauth' : 'none',
    hasOfflineRefresh,
    scopes,
    errorMessage: existing.errorMessage,
    updatedAt: existing.updatedAt,
  };
}

export function getDecryptedGmailOAuthCredentials(uid: string): GmailOAuthSecretPayload | null {
  const vault = readVault();
  const existing = vault[recordKey(uid, 'gmail_oauth')];
  if (!existing || existing.status !== 'connected') return null;

  const raw = decryptSecret(existing);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GmailOAuthSecretPayload>;
    if (parsed.email && (parsed.accessToken || parsed.refreshToken)) {
      return {
        email: parsed.email,
        accessToken: parsed.accessToken || '',
        refreshToken: parsed.refreshToken,
        expiresAtMs: parsed.expiresAtMs,
        scope: parsed.scope || 'https://www.googleapis.com/auth/gmail.readonly',
        hasOfflineAccess: Boolean(parsed.refreshToken || parsed.hasOfflineAccess),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function markGmailOAuthStatus(
  uid: string,
  status: KeyStatusType,
  errorMessage = ''
): void {
  const vault = readVault();
  const key = recordKey(uid, 'gmail_oauth');
  const existing = vault[key];
  if (!existing) return;
  existing.status = status;
  existing.errorMessage = errorMessage.slice(0, 300);
  existing.updatedAt = new Date().toISOString();
  vault[key] = existing;
  writeVault(vault);
}

export function deleteGmailOAuthCredentials(uid: string): GmailOAuthPublicStatus {
  const vault = readVault();
  delete vault[recordKey(uid, 'gmail_oauth')];
  delete vault[`${uid}::gmail_imap`];
  writeVault(vault);
  return {
    connected: false,
    email: '',
    authMethod: 'none',
    hasOfflineRefresh: false,
    scopes: [],
    errorMessage: '',
    updatedAt: new Date().toISOString(),
  };
}

export function listUidsWithOfflineGmail(): string[] {
  const vault = readVault();
  const uids = new Set<string>();
  for (const record of Object.values(vault)) {
    if (record.provider !== 'gmail_oauth' || record.status !== 'connected') continue;
    const raw = decryptSecret(record);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Partial<GmailOAuthSecretPayload>;
      if (parsed.refreshToken) {
        uids.add(record.uid);
      }
    } catch {
      // ignore
    }
  }
  return Array.from(uids);
}

/**
 * Rehydrates opaque AES-256-GCM envelopes persisted in the authenticated user's Firestore
 * `credentials` subcollection after a stateless container restart. Only valid envelopes that
 * authenticate cleanly against the server's GCM auth tag and master key are accepted.
 */
export function hydrateEncryptedEnvelopes(
  uid: string,
  envelopes: EncryptedEnvelope[]
): { restored: InternalVaultSlot[]; invalid: InternalVaultSlot[] } {
  const vault = readVault();
  const restored: InternalVaultSlot[] = [];
  const invalid: InternalVaultSlot[] = [];
  let changed = false;

  for (const env of envelopes) {
    const validSlot =
      env.provider === 'openai' ||
      env.provider === 'gemini' ||
      env.provider === 'anthropic' ||
      env.provider === 'tavily' ||
      env.provider === 'gmail_oauth';
    if (!validSlot || !env.iv || !env.authTag || !env.ciphertext) continue;

    const k = recordKey(uid, env.provider);
    if (vault[k] && decryptSecret(vault[k]) !== null) {
      restored.push(env.provider);
      continue;
    }

    const verifiedPlaintext = decryptSecret({
      iv: env.iv,
      authTag: env.authTag,
      ciphertext: env.ciphertext,
    });

    if (verifiedPlaintext !== null) {
      vault[k] = {
        uid,
        provider: env.provider,
        iv: env.iv,
        authTag: env.authTag,
        ciphertext: env.ciphertext,
        keyHint: String(env.keyHint || '').slice(0, 320),
        status: env.status === 'connected' || env.status === 'invalid' ? env.status : 'connected',
        errorMessage: String(env.errorMessage || '').slice(0, 300),
        updatedAt: env.updatedAt || new Date().toISOString(),
      };
      restored.push(env.provider);
      changed = true;
    } else {
      invalid.push(env.provider);
    }
  }

  if (changed) {
    writeVault(vault);
  }

  return { restored, invalid };
}
