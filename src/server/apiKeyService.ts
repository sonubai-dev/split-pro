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

export interface ApiKeyManagerConfig {
  signingSecret?: string;
  masterApiKey?: string;
  persistFilePath?: string;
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
 * Cryptographic API key manager supporting:
 * - Hash-indexed in-memory key store with optional local JSON persistence
 * - HMAC-SHA256 verifiable token payloads surviving serverless cold starts
 * - Per-key revocation and sliding-window rate limiting
 * - Timing-safe env master key override (`VISTARO_API_KEY`)
 */
export class ApiKeyManager {
  private readonly signingSecret: string;
  private readonly masterApiKey?: string;
  private readonly persistFilePath?: string;
  private readonly keysByHash = new Map<string, StoredApiKeyEntry>();
  private readonly keyHashById = new Map<string, string>();
  private readonly revokedKeyIds = new Set<string>();
  private readonly rateBuckets = new Map<string, number[]>();

  constructor(config: ApiKeyManagerConfig = {}) {
    this.signingSecret =
      config.signingSecret ||
      process.env.API_KEY_SECRET ||
      process.env.VISTARO_ADMIN_SECRET ||
      'dev_vistaro_key_signing_secret_2026';
    this.masterApiKey = config.masterApiKey ?? process.env.VISTARO_API_KEY;
    this.persistFilePath = config.persistFilePath;

    if (
      !config.signingSecret &&
      !process.env.API_KEY_SECRET &&
      !process.env.VISTARO_ADMIN_SECRET
    ) {
      console.warn(
        '[VistaroAI Keys] Warning: using development fallback API_KEY_SECRET. Set API_KEY_SECRET in production.'
      );
    }

    this.loadFromDisk();
  }

  private signPayload(keyId: string, payloadB64Url: string): string {
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(`${keyId}.${payloadB64Url}`, 'utf8')
      .digest('hex')
      .slice(0, 32);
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
    const userId = (opts.userId || 'user_default').trim() || 'user_default';
    const name = (opts.name || 'AI Agent Key').trim().slice(0, 100) || 'AI Agent Key';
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
    const rawKey = `vst_live_${keyId}_${payloadB64Url}_${signature}`;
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

    // 1. Environment master key check (timing-safe)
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

    // 2. Stored hash lookup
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

    // 3. Stateless HMAC-signed token verification (survives serverless cold starts)
    if (!trimmed.startsWith('vst_live_')) {
      return { valid: false, reason: 'invalid_key' };
    }
    const body = trimmed.slice('vst_live_'.length);
    const parts = body.split('_');
    // vk_<hex> splits into ['vk', '<hex>', '<payloadB64>', '<sig>'] -> 4 parts
    if (parts.length !== 4) {
      return { valid: false, reason: 'invalid_key' };
    }
    const keyId = `${parts[0]}_${parts[1]}`;
    const payloadB64Url = parts[2];
    const providedSig = parts[3];

    if (this.revokedKeyIds.has(keyId)) {
      return { valid: false, reason: 'revoked' };
    }

    const expectedSig = this.signPayload(keyId, payloadB64Url);
    if (!timingSafeMatch(providedSig, expectedSig)) {
      return { valid: false, reason: 'invalid_key' };
    }

    try {
      const decoded = JSON.parse(
        Buffer.from(payloadB64Url, 'base64url').toString('utf8')
      ) as SignedTokenPayload;

      if (!decoded || decoded.id !== keyId || !decoded.uid) {
        return { valid: false, reason: 'invalid_key' };
      }

      const hydrated: StoredApiKeyEntry = {
        keyId: decoded.id,
        keyHash: hash,
        prefix: `${trimmed.slice(0, 18)}...${trimmed.slice(-4)}`,
        name: 'Verified Stateless Key',
        userId: decoded.uid,
        scopes: sanitizeScopes(decoded.sc),
        rateLimitPerMin:
          typeof decoded.rl === 'number' && decoded.rl > 0 ? decoded.rl : 120,
        status: 'active',
        createdAt: new Date(decoded.iat || Date.now()).toISOString(),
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
    } catch {
      return { valid: false, reason: 'invalid_key' };
    }
  }

  public listKeys(userId?: string): ApiKeyPublicRecord[] {
    const results: ApiKeyPublicRecord[] = [];
    for (const entry of this.keysByHash.values()) {
      if (userId && entry.userId !== userId) continue;
      results.push(toPublicRecord(entry));
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      if (keyIdOrRaw.startsWith('vk_')) {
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

export function authenticateAgentRequest(
  req: AuthenticatedAgentRequest,
  res: Response,
  keyManager: ApiKeyManager,
  options: { requiredScope?: ApiKeyScope; allowPublicDemo?: boolean } = {}
): AgentAuthContext | null {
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

  const verification = keyManager.verifyKey(rawKey);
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
  return (req: AuthenticatedAgentRequest, res: Response, next: NextFunction) => {
    const auth = authenticateAgentRequest(req, res, keyManager, options);
    if (!auth) return;
    next();
  };
}
