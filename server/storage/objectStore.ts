import fs from 'fs';
import path from 'path';

export interface StoredObjectRef {
  storageKey: string;
  sizeBytes: number;
  contentType: string;
}

const OBJECTS_ROOT = path.resolve(process.cwd(), 'data', 'objects');

function validateUid(uid: string): void {
  if (!/^[a-zA-Z0-9_\-]+$/.test(uid) || uid.length > 128) {
    throw new Error('Invalid user identifier.');
  }
}

function validateSafeObjectKey(key: string): string {
  const cleaned = path.basename(key).replace(/[^a-zA-Z0-9._\-]/g, '_');
  if (!cleaned || cleaned.length > 180) {
    throw new Error('Invalid object storage key.');
  }
  return cleaned;
}

function resolveUserObjectPath(uid: string, objectKey: string): string {
  validateUid(uid);
  const safeKey = validateSafeObjectKey(objectKey);
  const userDir = path.resolve(OBJECTS_ROOT, uid);
  if (!userDir.startsWith(OBJECTS_ROOT + path.sep)) {
    throw new Error('Invalid object directory.');
  }
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true, mode: 0o700 });
  }
  const resolved = path.resolve(userDir, safeKey);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Invalid object storage path.');
  }
  return resolved;
}

function getGcsBucket(): string | null {
  const bucket = process.env.GCS_BUCKET_NAME?.trim();
  return bucket ? bucket : null;
}

async function getMetadataAccessToken(): Promise<string | null> {
  try {
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(2000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

export async function putPrivateObject(params: {
  uid: string;
  objectKey: string;
  buffer: Buffer;
  contentType: string;
}): Promise<StoredObjectRef> {
  const { uid, objectKey, buffer, contentType } = params;
  const safeKey = validateSafeObjectKey(objectKey);
  const fullStorageKey = `users/${uid}/documents/${safeKey}`;

  // Always write confined local private copy for low-latency processing
  const localPath = resolveUserObjectPath(uid, safeKey);
  fs.writeFileSync(localPath, buffer, { mode: 0o600 });

  // If Cloud Storage bucket is configured in production (e.g. Cloud Run), persist object there too
  const gcsBucket = getGcsBucket();
  if (gcsBucket) {
    const token = await getMetadataAccessToken();
    if (token) {
      const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(
        gcsBucket
      )}/o?uploadType=media&name=${encodeURIComponent(fullStorageKey)}`;
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': contentType || 'application/octet-stream',
        },
        body: new Uint8Array(buffer),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new Error(`Private Cloud Storage upload failed (HTTP ${res.status}).`);
      }
    }
  }

  return {
    storageKey: fullStorageKey,
    sizeBytes: buffer.length,
    contentType,
  };
}

export async function getPrivateObject(uid: string, objectKey: string): Promise<Buffer | null> {
  const safeKey = validateSafeObjectKey(objectKey);
  const localPath = resolveUserObjectPath(uid, safeKey);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }

  const gcsBucket = getGcsBucket();
  if (gcsBucket) {
    const token = await getMetadataAccessToken();
    if (token) {
      const fullStorageKey = `users/${uid}/documents/${safeKey}`;
      const downloadUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(
        gcsBucket
      )}/o/${encodeURIComponent(fullStorageKey)}?alt=media`;
      const res = await fetch(downloadUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const buf = Buffer.from(arr);
        fs.writeFileSync(localPath, buf, { mode: 0o600 });
        return buf;
      }
    }
  }

  return null;
}

export async function deletePrivateObject(uid: string, objectKey: string): Promise<void> {
  const safeKey = validateSafeObjectKey(objectKey);
  const localPath = resolveUserObjectPath(uid, safeKey);
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }

  const gcsBucket = getGcsBucket();
  if (gcsBucket) {
    const token = await getMetadataAccessToken();
    if (token) {
      const fullStorageKey = `users/${uid}/documents/${safeKey}`;
      const deleteUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(
        gcsBucket
      )}/o/${encodeURIComponent(fullStorageKey)}`;
      await fetch(deleteUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      }).catch(() => undefined);
    }
  }
}
