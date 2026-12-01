import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export type ApiKeyScope =
  | 'mcp:read'
  | 'mcp:write'
  | 'slicer:write'
  | 'generations:write'
  | 'admin';

export const ALL_API_KEY_SCOPES: ApiKeyScope[] = [
  'mcp:read',
  'mcp:write',
  'slicer:write',
  'generations:write',
  'admin',
];

export const DEFAULT_USER_KEY_SCOPES: ApiKeyScope[] = [
  'mcp:read',
  'mcp:write',
  'slicer:write',
  'generations:write',
];

export interface ApiKeyPublicRecord {
  keyId: string;
  prefix: string;
  name: string;
  userId: string;
  scopes: ApiKeyScope[];
  rateLimitPerMin: number;
  status: 'active' | 'revoked';
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
}

export interface ProvisionedApiKey extends ApiKeyPublicRecord {
  key: string;
}

interface StoredApiKeyEntry extends ApiKeyPublicRecord {
  keyHash: string;
}

interface SignedTokenPayload {
  id: string;
  uid: string;
  sc: ApiKeyScope[];
  rl: number;
  iat: number;
}

export interface VerifyKeyResult {
  valid: boolean;
  reason?: 'missing' | 'invalid_key' | 'revoked';
  isMaster?: boolean;
  record?: ApiKeyPublicRecord;
}

export interface AgentAuthContext {
  keyId: string;
  userId: string;
  scopes: ApiKeyScope[];
  isMaster: boolean;
  rateLimitPerMin: number;
}

export interface RevocationStore {
  isRevoked(keyId: string): Promise<boolean>;
  markRevoked(keyId: string, userId?: string): Promise<void>;
}

export interface ApiKeyManagerConfig {
  signingSecret?: string;
  masterApiKey?: string;
  persistFilePath?: string;
  revocationStore?: RevocationStore;
}

const VALID_SCOPES_SET = new Set<string>(ALL_API_KEY_SCOPES);

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeScopes(scopes?: ApiKeyScope[]): ApiKeyScope[] {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    return [...DEFAULT_USER_KEY_SCOPES];
  }
  const filtered = scopes.filter((s): s is ApiKeyScope => VALID_SCOPES_SET.has(s));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : [...DEFAULT_USER_KEY_SCOPES];
}

function toPublicRecord(entry: StoredApiKeyEntry): ApiKeyPublicRecord {
  const { keyHash: _ignored, ...pub } = entry;
  return { ...pub, scopes: [...pub.scopes] };
}

/**
 * Optional Vercel KV / Upstash Redis REST adapter for cross-instance revocation.
 */
export function createEnvRevocationStore(): RevocationStore | undefined {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return undefined;

  const base = url.replace(/\/+$/, '');
  return {
    async isRevoked(keyId: string): Promise<boolean> {
      try {
        const res = await fetch(`${base}/get/${encodeURIComponent(`vistaro:revoked:${keyId}`)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return false;
        const json = (await res.json()) as { result?: string | null };
        return Boolean(json?.result);
      } catch {
        return false;
      }
    },
    async markRevoked(keyId: string): Promise<void> {
      try {
        await fetch(`${base}/set/${encodeURIComponent(`vistaro:revoked:${keyId}`)}/1`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Best-effort network sync
      }
    },
  };
}

/**
 * Cryptographic API key manager supporting:
 * - Hash-indexed in-memory key store with optional local JSON persistence
 * - HMAC-SHA256 verifiable token payloads surviving serverless cold starts (`.` delimited)
 * - Cross-instance async revocation store support + instant revocation
 * - Per-key sliding-window rate limiting with stale-bucket pruning
 * - Timing-safe env master key override (`VISTARO_API_KEY`)
 */
export class ApiKeyManager {
  private readonly signingSecret: string;
  private readonly masterApiKey?: string;
  private readonly persistFilePath?: string;
  private readonly revocationStore?: RevocationStore;
  private readonly keysByHash = new Map<string, StoredApiKeyEntry>();
  private readonly keyHashById = new Map<string, string>();
  private readonly revokedKeyIds = new Set<string>();
  private readonly rateBuckets = new Map<string, number[]>();

  constructor(config: ApiKeyManagerConfig = {}) {
    const resolvedSecret =
      config.signingSecret ||
      process.env.API_KEY_SECRET ||
      process.env.VISTARO_ADMIN_SECRET;

    const isProd =
      process.env.NODE_ENV === 'production' ||
      process.env.VERCEL_ENV === 'production';

    if (!resolvedSecret && isProd) {
      throw new Error(
        '[VistaroAI Keys] Fatal: API_KEY_SECRET (or VISTARO_ADMIN_SECRET) must be set in production.'
      );
    }

    if (!resolvedSecret) {
      console.warn(
        '[VistaroAI Keys] Warning: using development fallback API_KEY_SECRET. Set API_KEY_SECRET in production.'
      );
    }

    this.signingSecret = resolvedSecret || 'dev_vistaro_key_signing_secret_2026';
    this.masterApiKey = config.masterApiKey ?? process.env.VISTARO_API_KEY;
    this.persistFilePath = config.persistFilePath;
    this.revocationStore = config.revocationStore ?? createEnvRevocationStore();

    this.loadFromDisk();
  }

  private signPayload(keyId: string, payloadB64Url: string): string {
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(`${keyId}.${payloadB64Url}`, 'utf8')
      .digest('hex')
      .slice(0, 32);
  }

  private parseSignedToken(
    trimmed: string
  ): { keyId: string; payloadB64Url: string; providedSig: string } | null {
    if (!trimmed.startsWith('vst_live_')) return null;
    const body = trimmed.slice('vst_live_'.length);

    // Primary dot-separated format: vk_<hex>.<payloadB64Url>.<sigHex>
    const dotParts = body.split('.');
    if (dotParts.length === 3 && dotParts[0].startsWith('vk_')) {
      return {
        keyId: dotParts[0],
        payloadB64Url: dotParts[1],
        providedSig: dotParts[2],
      };
    }

    // Legacy underscore fallback for existing vk_<hex>_<payload>_<sig> tokens
    const firstSep = body.indexOf('_', 3); // skip `vk_`
    const lastSep = body.lastIndexOf('_');
    if (firstSep > 3 && lastSep > firstSep) {
      return {
        keyId: body.slice(0, firstSep),
        payloadB64Url: body.slice(firstSep + 1, lastSep),
        providedSig: body.slice(lastSep + 1),
      };
    }

    return null;
  }

  private decodeVerifiedToken(
    trimmed: string
  ): { decoded: SignedTokenPayload; keyId: string } | null {
    const parsed = this.parseSignedToken(trimmed);
    if (!parsed) return null;

    const expectedSig = this.signPayload(parsed.keyId, parsed.payloadB64Url);
    if (!timingSafeMatch(parsed.providedSig, expectedSig)) {
      return null;
    }

    try {
      const decoded = JSON.parse(
        Buffer.from(parsed.payloadB64Url, 'base64url').toString('utf8')
      ) as SignedTokenPayload;
      if (!decoded || decoded.id !== parsed.keyId || !decoded.uid) {
        return null;
      }
      return { decoded, keyId: parsed.keyId };
    } catch {
      return null;
    }
  }

  private loadFromDisk(): void {
    if (!this.persistFilePath) return;
    try {
      if (!fs.existsSync(this.persistFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistFilePath, 'utf8'));
      if (Array.isArray(raw?.keys)) {
        for (const item of raw.keys as StoredApiKeyEntry[]) {
          if (item?.keyHash && item?.keyId) {
            this.keysByHash.set(item.keyHash, item);
            this.keyHashById.set(item.keyId, item.keyHash);
            if (item.status === 'revoked') {
              this.revokedKeyIds.add(item.keyId);
            }
          }
        }
      }
      if (Array.isArray(raw?.revokedKeyIds)) {
        for (const id of raw.revokedKeyIds as string[]) {
          this.revokedKeyIds.add(id);
        }
      }
    } catch {
      // Read-only or missing file is non-fatal (e.g. Vercel serverless)
    }
  }

  private saveToDisk(): void {
    if (!this.persistFilePath) return;
    try {
      const dir = path.dirname(this.persistFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const data = {
        keys: Array.from(this.keysByHash.values()),
        revokedKeyIds: Array.from(this.revokedKeyIds),
      };
      fs.writeFileSync(this.persistFilePath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // Serverless / read-only filesystems skip disk persistence cleanly
    }
  }

  public createKey(opts: {
    name?: string;
    userId?: string;
    scopes?: ApiKeyScope[];
    rateLimitPerMin?: number;
  } = {}): ProvisionedApiKey {
    const keyId = `vk_${crypto.randomBytes(5).toString('hex')}`;
    const userId =
      typeof opts.userId === 'string' && opts.userId.trim()
        ? opts.userId.trim()
        : 'user_default';
    const name =
      typeof opts.name === 'string' && opts.name.trim()
        ? opts.name.trim().slice(0, 100)
        : 'AI Agent Key';
    const scopes = sanitizeScopes(opts.scopes);
    const rateLimitPerMin =
      typeof opts.rateLimitPerMin === 'number' && opts.rateLimitPerMin > 0
        ? Math.min(5000, Math.floor(opts.rateLimitPerMin))
        : 120;
    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();

    const payload: SignedTokenPayload = {
      id: keyId,
      uid: userId,
      sc: scopes,
      rl: rateLimitPerMin,
      iat: nowMs,
    };
    const payloadB64Url = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = this.signPayload(keyId, payloadB64Url);
    const rawKey = `vst_live_${keyId}.${payloadB64Url}.${signature}`;
    const prefix = `${rawKey.slice(0, 18)}...${rawKey.slice(-4)}`;

    const entry: StoredApiKeyEntry = {
      keyId,
      keyHash: sha256Hex(rawKey),
      prefix,
      name,
      userId,
      scopes,
      rateLimitPerMin,
      status: 'active',
      createdAt,
      lastUsedAt: null,
      requestCount: 0,
    };

    this.keysByHash.set(entry.keyHash, entry);
    this.keyHashById.set(entry.keyId, entry.keyHash);
    this.saveToDisk();

    return {
      ...toPublicRecord(entry),
      key: rawKey,
    };
  }

  public verifyKey(rawKey: string | null | undefined): VerifyKeyResult {
    if (!rawKey || typeof rawKey !== 'string') {
      return { valid: false, reason: 'missing' };
    }

    const trimmed = rawKey.trim();
    if (!trimmed) {
      return { valid: false, reason: 'missing' };
    }

    if (this.masterApiKey && timingSafeMatch(trimmed, this.masterApiKey)) {
      return {
        valid: true,
        isMaster: true,
        record: {
          keyId: 'master_env',
          prefix: 'vst_master_***',
          name: 'Environment Master API Key',
          userId: 'user_default',
          scopes: [...ALL_API_KEY_SCOPES],
          rateLimitPerMin: 2000,
          status: 'active',
          createdAt: new Date(0).toISOString(),
          lastUsedAt: new Date().toISOString(),
          requestCount: 0,
        },
      };
    }

    const hash = sha256Hex(trimmed);
    const stored = this.keysByHash.get(hash);
    if (stored) {
      if (stored.status === 'revoked' || this.revokedKeyIds.has(stored.keyId)) {
        return { valid: false, reason: 'revoked' };
      }
      stored.lastUsedAt = new Date().toISOString();
      stored.requestCount += 1;
      return {
        valid: true,
        isMaster: false,
        record: toPublicRecord(stored),
      };
    }

    const verified = this.decodeVerifiedToken(trimmed);
    if (!verified) {
      return { valid: false, reason: 'invalid_key' };
    }
    if (this.revokedKeyIds.has(verified.keyId)) {
      return { valid: false, reason: 'revoked' };
    }

    const hydrated: StoredApiKeyEntry = {
      keyId: verified.decoded.id,
      keyHash: hash,
      prefix: `${trimmed.slice(0, 18)}...${trimmed.slice(-4)}`,
      name: 'Verified Stateless Key',
      userId: verified.decoded.uid,
      scopes: sanitizeScopes(verified.decoded.sc),
      rateLimitPerMin:
        typeof verified.decoded.rl === 'number' && verified.decoded.rl > 0
          ? verified.decoded.rl
          : 120,
      status: 'active',
      createdAt: new Date(verified.decoded.iat || Date.now()).toISOString(),
      lastUsedAt: new Date().toISOString(),
      requestCount: 1,
    };
    this.keysByHash.set(hash, hydrated);
    this.keyHashById.set(hydrated.keyId, hash);

    return {
      valid: true,
      isMaster: false,
      record: toPublicRecord(hydrated),
    };
  }

  public async verifyKeyAsync(rawKey: string | null | undefined): Promise<VerifyKeyResult> {
    const syncRes = this.verifyKey(rawKey);
    if (!syncRes.valid || syncRes.isMaster || !syncRes.record) {
      return syncRes;
    }

    if (this.revocationStore) {
      const revokedRemotely = await this.revocationStore.isRevoked(syncRes.record.keyId);
      if (revokedRemotely) {
        this.revokedKeyIds.add(syncRes.record.keyId);
        const storedHash = this.keyHashById.get(syncRes.record.keyId);
        const entry = storedHash ? this.keysByHash.get(storedHash) : undefined;
        if (entry) entry.status = 'revoked';
        return { valid: false, reason: 'revoked' };
      }
    }

    return syncRes;
  }

  public listKeys(userId?: string): ApiKeyPublicRecord[] {
    const results: ApiKeyPublicRecord[] = [];
    for (const entry of this.keysByHash.values()) {
      if (userId && entry.userId !== userId) continue;
      results.push(toPublicRecord(entry));
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getKeyOwner(keyIdOrRaw: string): string | null {
    const hash = this.keyHashById.get(keyIdOrRaw) || sha256Hex(keyIdOrRaw);
    const entry = this.keysByHash.get(hash);
    if (entry) return entry.userId;
    const verified = this.decodeVerifiedToken(keyIdOrRaw);
    return verified?.decoded.uid ?? null;
  }

  public revokeKey(
    keyIdOrRaw: string,
    expectedUserId?: string
  ): { revoked: boolean; reason?: string; record?: ApiKeyPublicRecord } {
    if (!keyIdOrRaw) {
      return { revoked: false, reason: 'Missing keyId' };
    }

    let hash = this.keyHashById.get(keyIdOrRaw);
    if (!hash) {
      const rawHash = sha256Hex(keyIdOrRaw);
      if (this.keysByHash.has(rawHash)) {
        hash = rawHash;
      }
    }

    const entry = hash ? this.keysByHash.get(hash) : undefined;
    if (!entry) {
      // Support raw signed vst_live_... token revocation on stateless instances
      const verified = this.decodeVerifiedToken(keyIdOrRaw);
      if (verified) {
        if (expectedUserId && verified.decoded.uid !== expectedUserId) {
          return { revoked: false, reason: 'Forbidden: key belongs to a different user' };
        }
        this.revokedKeyIds.add(verified.keyId);
        this.saveToDisk();
        return { revoked: true };
      }

      if (keyIdOrRaw.startsWith('vk_') && !expectedUserId) {
        this.revokedKeyIds.add(keyIdOrRaw);
        this.saveToDisk();
        return { revoked: true };
      }

      return { revoked: false, reason: 'Key not found' };
    }

    if (expectedUserId && entry.userId !== expectedUserId) {
      return { revoked: false, reason: 'Forbidden: key belongs to a different user' };
    }

    entry.status = 'revoked';
    this.revokedKeyIds.add(entry.keyId);
    this.saveToDisk();

    return {
      revoked: true,
      record: toPublicRecord(entry),
    };
  }

  public async revokeKeyAsync(
    keyIdOrRaw: string,
    expectedUserId?: string
  ): Promise<{ revoked: boolean; reason?: string; record?: ApiKeyPublicRecord }> {
    const res = this.revokeKey(keyIdOrRaw, expectedUserId);
    if (res.revoked && this.revocationStore) {
      const resolvedId =
        res.record?.keyId ||
        this.parseSignedToken(keyIdOrRaw)?.keyId ||
        (keyIdOrRaw.startsWith('vk_') ? keyIdOrRaw : undefined);
      if (resolvedId) {
        await this.revocationStore.markRevoked(resolvedId, res.record?.userId);
      }
    }
    return res;
  }

  public hasScope(scopes: ApiKeyScope[], required?: ApiKeyScope): boolean {
    if (!required) return true;
    return scopes.includes('admin') || scopes.includes(required);
  }

  public checkRateLimit(
    keyId: string,
    maxPerMin = 120
  ): { allowed: boolean; remaining: number; resetSeconds: number } {
    const now = Date.now();
    const windowStart = now - 60_000;

    // Opportunistically prune stale buckets to bound memory
    if (this.rateBuckets.size > 1000) {
      for (const [bucketKey, timestamps] of this.rateBuckets.entries()) {
        if (!timestamps.length || timestamps[timestamps.length - 1] <= windowStart) {
          this.rateBuckets.delete(bucketKey);
        }
      }
    }

    const existing = this.rateBuckets.get(keyId) || [];
    const recent = existing.filter((ts) => ts > windowStart);

    if (recent.length >= maxPerMin) {
      const oldestInWindow = recent[0] ?? now;
      const resetSeconds = Math.max(1, Math.ceil((oldestInWindow + 60_000 - now) / 1000));
      this.rateBuckets.set(keyId, recent);
      return { allowed: false, remaining: 0, resetSeconds };
    }

    recent.push(now);
    this.rateBuckets.set(keyId, recent);
    return {
      allowed: true,
      remaining: Math.max(0, maxPerMin - recent.length),
      resetSeconds: 60,
    };
  }
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedGoogleCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function defaultLoadGoogleCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && Date.now() < cachedGoogleCerts.expiresAtMs) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Firebase X509 certificates (${res.status}).`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  const certs = (await res.json()) as Record<string, string>;
  cachedGoogleCerts = { certs, expiresAtMs: Date.now() + ttlMs };
  return certs;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 signature, kid, iss, aud, exp, sub).
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: {
    projectId?: string;
    certsLoader?: () => Promise<Record<string, string>>;
  } = {}
): Promise<{ valid: boolean; uid?: string; email?: string; reason?: string }> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return { valid: false, reason: 'Malformed JWT structure' };
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
      return { valid: false, reason: 'Unsupported JWT algorithm or missing kid' };
    }

    const loader = options.certsLoader || defaultLoadGoogleCerts;
    const certs = await loader();
    const pemCert = certs?.[header.kid];
    if (!pemCert) {
      return { valid: false, reason: 'Unknown Firebase signing key ID' };
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`, 'utf8');
    verifier.end();
    const sigBuf = Buffer.from(sigB64, 'base64url');
    const sigValid = verifier.verify(pemCert, sigBuf);
    if (!sigValid) {
      return { valid: false, reason: 'Invalid JWT RS256 signature' };
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    const uid = payload.user_id || payload.sub;
    const projectId =
      options.projectId ||
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID;

    if (typeof uid !== 'string' || !uid) {
      return { valid: false, reason: 'Missing JWT subject' };
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return { valid: false, reason: 'Expired Firebase token' };
    }
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
      return { valid: false, reason: 'Invalid iat claim' };
    }
    if (projectId) {
      if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
        return { valid: false, reason: 'Token aud/iss mismatch' };
      }
    } else if (
      typeof payload.iss !== 'string' ||
      !payload.iss.startsWith('https://securetoken.google.com/')
    ) {
      return { valid: false, reason: 'Invalid Firebase issuer' };
    }

    return {
      valid: true,
      uid,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
  } catch {
    return { valid: false, reason: 'JWT verification error' };
  }
}

/**
 * Extracts API key from Authorization Bearer, X-API-Key, X-Vistaro-Key, or ?api_key=.
 */
export function extractApiKey(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim()) {
    return xApiKey.trim();
  }

  const xVistaroKey = req.headers['x-vistaro-key'];
  if (typeof xVistaroKey === 'string' && xVistaroKey.trim()) {
    return xVistaroKey.trim();
  }

  const queryKey = req.query?.api_key;
  if (typeof queryKey === 'string' && queryKey.trim()) {
    return queryKey.trim();
  }

  return null;
}

export interface AuthenticatedAgentRequest extends Request {
  agentAuth?: AgentAuthContext;
}

export async function authenticateAgentRequest(
  req: AuthenticatedAgentRequest,
  res: Response,
  keyManager: ApiKeyManager,
  options: { requiredScope?: ApiKeyScope; allowPublicDemo?: boolean } = {}
): Promise<AgentAuthContext | null> {
  const rawKey = extractApiKey(req);

  if (!rawKey && options.allowPublicDemo) {
    const demoCtx: AgentAuthContext = {
      keyId: 'public_demo',
      userId: 'user_default',
      scopes: [...DEFAULT_USER_KEY_SCOPES],
      isMaster: false,
      rateLimitPerMin: 60,
    };
    const rate = keyManager.checkRateLimit(demoCtx.keyId, demoCtx.rateLimitPerMin);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.resetSeconds));
      res.status(429).json({
        success: false,
        error: 'Rate limit exceeded for demo tier.',
      });
      return null;
    }
    req.agentAuth = demoCtx;
    return demoCtx;
  }

  const verification = await keyManager.verifyKeyAsync(rawKey);
  if (!verification.valid || !verification.record) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="VistaroAI Agent Gateway"');
    res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message:
        verification.reason === 'revoked'
          ? 'This Vistaro API key has been revoked.'
          : 'Missing or invalid Vistaro API key. Provide Authorization: Bearer vst_live_..., X-API-Key, X-Vistaro-Key, or ?api_key=.',
    });
    return null;
  }

  const rec = verification.record;
  const rate = keyManager.checkRateLimit(rec.keyId, rec.rateLimitPerMin);
  res.setHeader('X-RateLimit-Limit', String(rec.rateLimitPerMin));
  res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.resetSeconds));
    res.status(429).json({
      success: false,
      error: 'Too Many Requests',
      message: `API key rate limit (${rec.rateLimitPerMin}/min) exceeded.`,
    });
    return null;
  }

  if (options.requiredScope && !keyManager.hasScope(rec.scopes, options.requiredScope)) {
    res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: `API key scope missing required permission: '${options.requiredScope}'.`,
    });
    return null;
  }

  const ctx: AgentAuthContext = {
    keyId: rec.keyId,
    userId: rec.userId,
    scopes: rec.scopes,
    isMaster: Boolean(verification.isMaster),
    rateLimitPerMin: rec.rateLimitPerMin,
  };
  req.agentAuth = ctx;
  return ctx;
}

export function createApiKeyAuthMiddleware(
  keyManager: ApiKeyManager,
  options: { requiredScope?: ApiKeyScope; allowPublicDemo?: boolean } = {}
) {
  return async (req: AuthenticatedAgentRequest, res: Response, next: NextFunction) => {
    const auth = await authenticateAgentRequest(req, res, keyManager, options);
    if (!auth) return;
    next();
  };
}
