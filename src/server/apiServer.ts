import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import {
  verifyGpuWebhookSignature,
  ProductionCreditManager,
  DistributedGpuQueue,
  GpuWorkerJobPayload,
  GpuWorkerProgressEvent,
} from './gpuWorkerPipeline.js';
import { evaluatePromptSafety, sanitizeNegativePrompt } from './promptSafetyGuard.js';
import { telemetry } from './observability.js';
import {
  ApiKeyManager,
  ApiKeyScope,
  AuthenticatedAgentRequest,
  createApiKeyAuthMiddleware,
  extractApiKey,
  RevocationStore,
  verifyFirebaseIdToken,
} from './apiKeyService.js';
import {
  CalculateSlicesSchema,
  CreateGenerationSchema,
  CreateKeySchema,
  InspectImageSchema,
  PlanMotionSchema,
  PresignUploadSchema,
  SliceSvgSchema,
  SuggestLayoutsSchema,
  ToolExecuteSchema,
} from './agentGateway.js';
import {
  executeGatewayTool,
  McpGatewayDeps,
  mountMcpRoutes,
} from './mcpGateway.js';
import { getAgentManifest, getUnifiedOpenApiSpec } from './openApiGenerator.js';

export interface ApiServerConfig {
  gpuWebhookSecret?: string;
  billingWebhookSecret?: string;
  apiKeySecret?: string;
  masterApiKey?: string;
  keyPersistPath?: string;
  revocationStore?: RevocationStore;
  firebaseProjectId?: string;
  firebaseCertsLoader?: () => Promise<Record<string, string>>;
  allowPublicDemo?: boolean;
  dispatchToBrowser?: (tool: string, args: Record<string, any>) => Promise<any>;
  enableRateLimit?: boolean;
  maxGenerationsPerMinute?: number;
}

export function createApiServer(config: ApiServerConfig = {}) {
  const app = express();
  app.set('trust proxy', 1);

  const usingDefaultGpuSecret = !config.gpuWebhookSecret && !process.env.GPU_WEBHOOK_SECRET;
  const usingDefaultBillingSecret = !config.billingWebhookSecret && !process.env.BILLING_WEBHOOK_SECRET;
  if (usingDefaultGpuSecret || usingDefaultBillingSecret) {
    console.warn('[VistaroAI API] Warning: using development fallback webhook secret(s). Set GPU_WEBHOOK_SECRET and BILLING_WEBHOOK_SECRET in production.');
  }

  const gpuWebhookSecret =
    config.gpuWebhookSecret || process.env.GPU_WEBHOOK_SECRET || 'dev_gpu_webhook_secret_2026';
  const billingWebhookSecret =
    config.billingWebhookSecret || process.env.BILLING_WEBHOOK_SECRET || 'dev_billing_webhook_secret_2026';

  const creditManager = new ProductionCreditManager();
  const gpuQueue = new DistributedGpuQueue(creditManager);
  const apiKeyManager = new ApiKeyManager({
    signingSecret: config.apiKeySecret,
    masterApiKey: config.masterApiKey,
    persistFilePath: config.keyPersistPath,
    revocationStore: config.revocationStore,
  });
  const allowPublicDemo = config.allowPublicDemo ?? process.env.VISTARO_PUBLIC_DEMO === 'true';
  interface SseClient {
    res: Response;
    jobId?: string;
    userId?: string;
  }
  const sseClients = new Set<SseClient>();

  // Capture rawBody for cryptographic HMAC webhook verification
  app.use(
    express.json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  if (!allowedOrigins) {
    console.warn('[VistaroAI API] Warning: ALLOWED_ORIGINS not set; defaulting CORS origin to "*".');
  }

  app.use(
    cors({
      origin: allowedOrigins ?? '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Origin',
        'X-Requested-With',
        'Content-Type',
        'Accept',
        'Authorization',
        'X-API-Key',
        'X-Vistaro-Key',
        'X-Admin-Secret',
        'X-Request-Id',
        'Mcp-Session-Id',
        'Mcp-Protocol-Version',
        'Last-Event-ID',
      ],
      exposedHeaders: [
        'Mcp-Session-Id',
        'X-Request-Id',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
      ],
    })
  );

  // Request correlation ID & structured latency logging
  app.use((req: any, res: Response, next: NextFunction) => {
    const reqId = req.headers['x-request-id'] || crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('x-request-id', reqId);
    const start = Date.now();
    res.on('finish', () => {
      if (req.path !== '/api/generations/stream') {
        telemetry.log('info', 'http', `${req.method} ${req.path} -> ${res.statusCode}`, {
          reqId,
          latencyMs: Date.now() - start,
        });
      }
    });
    next();
  });

  // Tiered sliding-window rate limiters
  const generationLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.maxGenerationsPerMinute ?? 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.enableRateLimit === false,
    message: {
      error: 'Rate limit exceeded for video generation requests. Please retry shortly.',
    },
  });

  const presignLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.enableRateLimit === false,
  });

  function broadcastSseEvent(eventName: string, payload: Record<string, any>) {
    const formatted = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      if (client.res.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      if (client.jobId && payload.jobId && client.jobId !== payload.jobId) continue;
      if (client.userId && payload.userId && client.userId !== payload.userId) continue;
      client.res.write(formatted);
    }
  }

  // 1. Health & Telemetry Endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'healthy',
      service: 'vistaro-generative-api',
      queueDepth: gpuQueue.getQueueLength(),
      dlqCount: gpuQueue.getDeadLetterQueue().length,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/metrics', (_req: Request, res: Response) => {
    res.json({
      ...telemetry.getSnapshot(),
      queueDepth: gpuQueue.getQueueLength(),
      deadLetterQueueSize: gpuQueue.getDeadLetterQueue().length,
    });
  });

  // 2. Credit Balance Query
  app.get('/api/credits/:userId', (req: Request, res: Response) => {
    const userId = String(req.params.userId || 'user_default');
    res.json({
      userId,
      credits: creditManager.getBalance(userId),
    });
  });

  // 3. Presigned Direct-to-Storage Upload Contract
  const ALLOWED_MIME_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'video/mp4',
    'video/webm',
  ]);
  const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50MB

  app.post('/api/uploads/presign', presignLimiter, (req: Request, res: Response) => {
    const { fileName, mimeType, size } = req.body || {};
    if (!fileName || !mimeType || typeof size !== 'number') {
      res.status(400).json({ error: 'fileName, mimeType, and numeric size are required.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(415).json({ error: `Unsupported media type: ${mimeType}` });
      return;
    }
    if (size <= 0 || size > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: 'File size must be between 1 byte and 50MB.' });
      return;
    }

    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '');
    const fileKey = `uploads/generative/${Date.now()}-${crypto.randomBytes(4).toString('hex')}_${safeName}`;
    const bucketHost = process.env.R2_PUBLIC_HOST || 'https://storage.vistaro.io';

    res.json({
      uploadUrl: `${bucketHost}/signed-put/${fileKey}?X-Amz-Expires=300`,
      fileKey,
      publicUrl: `${bucketHost}/${fileKey}`,
      headers: {
        'Content-Type': mimeType,
      },
    });
  });

  // 4. Asynchronous Generation Submission (Prompt Guard + ACID Credit + Queue)
  app.post('/api/generations', generationLimiter, (req: Request, res: Response) => {
    const {
      userId = 'user_default',
      prompt,
      negativePrompt,
      model = 'wan-2.1-ultra',
      durationSeconds = 5,
      fps = 30,
      seed = Math.floor(Math.random() * 900000) + 100000,
      cameraMotion = { type: 'dolly_in', speed: 1.0, intensity: 1.0, curve: 'ease-in-out' },
      resolution = { width: 1920, height: 1080 },
      keyframeStorageUrl,
    } = req.body || {};

    // Phase 3: Pre-Flight Prompt Safety & Injection Guard
    const safety = evaluatePromptSafety(prompt, negativePrompt);
    if (!safety.allowed) {
      telemetry.recordSafetyBlock();
      telemetry.log('warn', 'safety', 'Prompt rejected by pre-flight safety guard', {
        userId,
        categories: safety.flaggedCategories,
      });
      res.status(422).json({
        error: safety.reason,
        flaggedCategories: safety.flaggedCategories,
      });
      return;
    }

    const cost = durationSeconds === 10 ? 30 : 15;
    const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const jobPayload: GpuWorkerJobPayload = {
      jobId,
      userId,
      model,
      prompt: safety.sanitizedPrompt,
      negativePrompt: sanitizeNegativePrompt(negativePrompt),
      seed,
      steps: 30,
      cfgScale: 7.0,
      cameraMotion,
      keyframeStorageUrl,
      resolution,
      durationSeconds,
      fps,
      webhookCallbackUrl: `${process.env.APP_URL || 'http://localhost:4000'}/api/webhooks/gpu`,
      webhookSecret: gpuWebhookSecret,
    };

    const enqueueResult = gpuQueue.enqueueJob(jobPayload, cost);
    if (!enqueueResult.success) {
      res.status(402).json({
        error: enqueueResult.error,
        creditsRemaining: creditManager.getBalance(userId),
      });
      return;
    }

    telemetry.recordJobSubmitted(cost);
    broadcastSseEvent('job_queued', {
      jobId,
      userId,
      model,
      queuePosition: gpuQueue.getQueueLength(),
      creditsRemaining: creditManager.getBalance(userId),
    });

    res.status(202).json({
      jobId,
      status: 'queued',
      creditCost: cost,
      creditsRemaining: creditManager.getBalance(userId),
      queueDepth: gpuQueue.getQueueLength(),
    });
  });

  // 4b. Job Cancellation & Credit Refund
  const handleCancelJob = (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const result = gpuQueue.cancelJob(jobId);
    if (!result.cancelled) {
      res.status(404).json({ error: 'Job not found or already completed.', refunded: 0 });
      return;
    }
    res.json({
      cancelled: true,
      jobId,
      refunded: result.refunded,
      creditsRemaining: result.userId ? creditManager.getBalance(result.userId) : undefined,
    });
  };
  app.post('/api/jobs/:jobId/cancel', handleCancelJob);
  app.post('/api/generations/:jobId/cancel', handleCancelJob);

  // 5. Real-Time SSE Progress Stream
  app.get('/api/generations/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const jobId = typeof req.query.jobId === 'string' && req.query.jobId ? req.query.jobId : undefined;
    const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : undefined;
    const client: SseClient = { res, jobId, userId };
    sseClients.add(client);
    telemetry.setActiveSseClients(sseClients.size);

    res.write(`event: connected\ndata: ${JSON.stringify({ status: 'listening', queueDepth: gpuQueue.getQueueLength() })}\n\n`);

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(client);
      telemetry.setActiveSseClients(sseClients.size);
    });
  });

  // 6. GPU Worker Webhook Receiver (HMAC-SHA256 Verified)
  app.post('/api/webhooks/gpu', (req: any, res: Response) => {
    const signature = String(req.headers['x-gpu-signature'] || '');
    const rawBody = req.rawBody || JSON.stringify(req.body);
    const isVerified = verifyGpuWebhookSignature(rawBody, signature, gpuWebhookSecret);

    if (!isVerified) {
      telemetry.log('warn', 'webhook', 'Rejected GPU webhook with invalid HMAC signature');
      res.status(401).json({ error: 'Invalid HMAC webhook signature.' });
      return;
    }

    const event = req.body as GpuWorkerProgressEvent;
    const result = gpuQueue.handleWorkerWebhook(event, true);

    if (event.status === 'completed') {
      telemetry.recordJobCompleted((event.gpuTelemetry?.inferenceTimeSec || 4.2) * 1000);
    } else if (event.status === 'failed') {
      telemetry.recordJobFailed(15);
    }

    broadcastSseEvent('job_progress', event as unknown as Record<string, any>);
    res.json({ received: true, processed: result.processed });
  });

  // 7. Billing / Stripe Credit Top-Up Webhook (HMAC-SHA256 Verified + Idempotent)
  app.post('/api/webhooks/billing', (req: any, res: Response) => {
    const signature = String(req.headers['x-billing-signature'] || '');
    const rawBody = req.rawBody || JSON.stringify(req.body);
    const isVerified = verifyGpuWebhookSignature(rawBody, signature, billingWebhookSecret);

    if (!isVerified) {
      res.status(401).json({ error: 'Invalid billing webhook signature.' });
      return;
    }

    const { eventId, userId, creditsToAdd } = req.body || {};
    if (!eventId || !userId || typeof creditsToAdd !== 'number' || creditsToAdd <= 0) {
      res.status(400).json({ error: 'eventId, userId, and positive creditsToAdd are required.' });
      return;
    }

    const topUp = creditManager.topUpCredits(userId, creditsToAdd, `billing_${eventId}`);
    telemetry.log('info', 'billing', 'Processed billing top-up webhook', {
      eventId,
      userId,
      creditsToAdd,
      duplicate: topUp.duplicate,
      newBalance: topUp.newBalance,
    });

    res.json({
      success: true,
      duplicate: Boolean(topUp.duplicate),
      newBalance: topUp.newBalance,
    });
  });

  // =========================================================================
  // 8. UNIVERSAL AGENT API GATEWAY, API KEY LIFECYCLE & MCP SERVER
  // =========================================================================
  const resolveServerUrl = (req: Request) => {
    const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    const proto = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
    const host = req.get('host') || 'localhost:4001';
    return `${proto}://${host}`;
  };

  interface KeyProvisionAuthResult {
    authorized: boolean;
    isAdmin: boolean;
    authenticatedUserId?: string;
  }

  const authorizeKeyProvision = async (
    req: Request,
    targetUserId?: string
  ): Promise<KeyProvisionAuthResult> => {
    const enforceAuth =
      process.env.NODE_ENV === 'production' ||
      process.env.VERCEL_ENV === 'production' ||
      process.env.VISTARO_REQUIRE_PROVISION_AUTH === 'true';

    // 1. Admin secret header (timing-safe)
    const adminSecret = process.env.VISTARO_ADMIN_SECRET;
    const providedAdmin = req.headers['x-admin-secret'];
    if (adminSecret && typeof providedAdmin === 'string') {
      const a = Buffer.from(adminSecret, 'utf8');
      const b = Buffer.from(providedAdmin, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return { authorized: true, isAdmin: true };
      }
    }

    // 2. Admin-scoped Vistaro API Key or cryptographically verified Firebase RS256 ID Token
    const token = extractApiKey(req);
    if (token) {
      if (token.startsWith('eyJ')) {
        const verifiedJwt = await verifyFirebaseIdToken(token, {
          projectId: config.firebaseProjectId,
          certsLoader: config.firebaseCertsLoader,
        });
        if (!verifiedJwt.valid || !verifiedJwt.uid) {
          return { authorized: false, isAdmin: false };
        }
        const authorized = Boolean(targetUserId && verifiedJwt.uid === targetUserId);
        return {
          authorized,
          isAdmin: false,
          authenticatedUserId: verifiedJwt.uid,
        };
      }

      const verifiedKey = await apiKeyManager.verifyKeyAsync(token);
      if (verifiedKey.valid && verifiedKey.record) {
        if (apiKeyManager.hasScope(verifiedKey.record.scopes, 'admin')) {
          return {
            authorized: true,
            isAdmin: true,
            authenticatedUserId: verifiedKey.record.userId,
          };
        }
        const ownerMatch = Boolean(targetUserId && verifiedKey.record.userId === targetUserId);
        return {
          authorized: ownerMatch,
          isAdmin: false,
          authenticatedUserId: verifiedKey.record.userId,
        };
      }
      if (enforceAuth) {
        return { authorized: false, isAdmin: false };
      }
    }

    if (!enforceAuth) {
      return { authorized: true, isAdmin: false };
    }

    return { authorized: false, isAdmin: false };
  };

  const mapGatewayErrorToHttp = (res: Response, err: any) => {
    const msg = err?.message || 'Gateway operation failed';
    if (msg.startsWith('Forbidden:')) {
      res.status(403).json({ success: false, error: msg });
      return;
    }
    if (msg.includes('not found')) {
      res.status(404).json({ success: false, error: msg });
      return;
    }
    if (msg.includes('Prompt rejected by safety guard')) {
      res.status(422).json({ success: false, error: msg });
      return;
    }
    if (msg.includes('Insufficient balance')) {
      res.status(402).json({ success: false, error: msg });
      return;
    }
    if (
      msg.includes('Blocked unsafe') ||
      msg.includes('Unable to resolve') ||
      msg.includes('Remote image') ||
      msg.includes('Failed to fetch remote image') ||
      msg.includes('Malformed SVG') ||
      msg.includes('Invalid') ||
      msg.includes('Provide one of') ||
      msg.includes('Only http and https') ||
      msg.includes('required')
    ) {
      res.status(400).json({ success: false, error: msg });
      return;
    }
    res.status(500).json({ success: false, error: msg });
  };

  function validateBody<T>(schema: { safeParse: (input: unknown) => any }, body: unknown, res: Response): T | null {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) {
      const issues = parsed.error?.issues?.map((i: any) => `${i.path?.join('.') || 'body'}: ${i.message}`).join('; ');
      res.status(400).json({
        success: false,
        error: `Invalid request payload: ${issues || 'validation failed'}`,
      });
      return null;
    }
    return parsed.data as T;
  }

  const gatewayDeps: McpGatewayDeps = {
    apiKeyManager,
    creditManager,
    gpuQueue,
    gpuWebhookSecret,
    allowPublicDemo,
    dispatchToBrowser: config.dispatchToBrowser,
    broadcastSseEvent,
    getOpenApiSpec: (url) => getUnifiedOpenApiSpec(url),
  };

  const makeAuthContext = (req: AuthenticatedAgentRequest) => ({
    userId: req.agentAuth!.userId,
    scopes: req.agentAuth!.scopes,
    keyId: req.agentAuth!.keyId,
    baseUrl: resolveServerUrl(req),
  });

  // Discovery endpoints (public)
  app.get('/api/openapi.json', (req: Request, res: Response) => {
    res.json(getUnifiedOpenApiSpec(resolveServerUrl(req)));
  });

  app.get('/api/.well-known/ai-plugin.json', (req: Request, res: Response) => {
    res.json(getAgentManifest(resolveServerUrl(req)));
  });

  app.get('/api/agent-manifest.json', (req: Request, res: Response) => {
    res.json(getAgentManifest(resolveServerUrl(req)));
  });

  // API Key Lifecycle Management
  app.post('/api/keys', async (req: Request, res: Response) => {
    const parsed = validateBody<{
      name?: string;
      userId?: string;
      scopes?: ApiKeyScope[];
      rateLimitPerMin?: number;
    }>(CreateKeySchema, req.body || {}, res);
    if (!parsed) return;

    const requestedUserId = parsed.userId || 'user_default';
    const authRes = await authorizeKeyProvision(req, requestedUserId);

    // For verified non-admin user tokens, mint keys strictly bound to their own verified uid
    const canProvision =
      authRes.isAdmin ||
      authRes.authorized ||
      Boolean(authRes.authenticatedUserId);

    if (!canProvision) {
      res.status(403).json({
        success: false,
        error: 'Forbidden',
        message: 'Key provisioning requires a valid Firebase ID token, admin secret, or admin-scoped key.',
      });
      return;
    }

    const finalUserId = authRes.isAdmin
      ? requestedUserId
      : authRes.authenticatedUserId || requestedUserId;

    // Never allow non-admin callers to self-grant 'admin' scope
    const finalScopes: ApiKeyScope[] | undefined = authRes.isAdmin
      ? parsed.scopes
      : parsed.scopes?.filter((s) => s !== 'admin');

    const provisioned = apiKeyManager.createKey({
      name: parsed.name,
      userId: finalUserId,
      scopes: finalScopes,
      rateLimitPerMin: parsed.rateLimitPerMin,
    });
    const serverUrl = resolveServerUrl(req);
    telemetry.log('info', 'keys', 'Provisioned agent API key', {
      keyId: provisioned.keyId,
      userId: provisioned.userId,
    });

    res.status(201).json({
      success: true,
      ...provisioned,
      mcpUrl: `${serverUrl}/api/mcp`,
      mcpAuthUrl: `${serverUrl}/api/mcp?api_key=${encodeURIComponent(provisioned.key)}`,
      mcpSseUrl: `${serverUrl}/api/mcp/sse`,
      openApiUrl: `${serverUrl}/api/openapi.json`,
      manifestUrl: `${serverUrl}/api/.well-known/ai-plugin.json`,
    });
  });

  app.get('/api/keys', async (req: Request, res: Response) => {
    const userId =
      typeof req.query.userId === 'string' && req.query.userId.trim()
        ? req.query.userId.trim()
        : undefined;
    const authRes = await authorizeKeyProvision(req, userId);

    if (!authRes.isAdmin && !authRes.authorized) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    res.json({
      success: true,
      keys: apiKeyManager.listKeys(userId),
    });
  });

  const handleRevokeKey = async (req: Request, res: Response) => {
    const keyId = String(req.params.keyId || '');
    const keyOwner = apiKeyManager.getKeyOwner(keyId);
    const bodyUserId = typeof req.body?.userId === 'string' ? req.body.userId : undefined;
    const authRes = await authorizeKeyProvision(req, keyOwner || bodyUserId);

    if (!authRes.isAdmin && !authRes.authorized) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    const expectedOwner = authRes.isAdmin
      ? undefined
      : authRes.authenticatedUserId || bodyUserId;
    const result = await apiKeyManager.revokeKeyAsync(keyId, expectedOwner);
    if (!result.revoked) {
      const code = result.reason?.startsWith('Forbidden') ? 403 : 404;
      res.status(code).json({ success: false, error: result.reason || 'Key not found' });
      return;
    }
    res.json({ success: true, revoked: true, keyId, record: result.record });
  };
  app.post('/api/keys/:keyId/revoke', handleRevokeKey);
  app.delete('/api/keys/:keyId', handleRevokeKey);

  // Mount Streamable HTTP (/api/mcp) & Legacy SSE (/api/mcp/sse) MCP Server
  mountMcpRoutes(app, gatewayDeps);

  // Versioned REST Agent Gateway (/api/v1/*)
  const requireRead = createApiKeyAuthMiddleware(apiKeyManager, { requiredScope: 'mcp:read', allowPublicDemo });
  const requireWrite = createApiKeyAuthMiddleware(apiKeyManager, { requiredScope: 'mcp:write', allowPublicDemo });
  const requireSlicer = createApiKeyAuthMiddleware(apiKeyManager, { requiredScope: 'slicer:write', allowPublicDemo });
  const requireGen = createApiKeyAuthMiddleware(apiKeyManager, { requiredScope: 'generations:write', allowPublicDemo });

  app.get('/api/v1/whoami', requireRead, (req: AuthenticatedAgentRequest, res: Response) => {
    const auth = req.agentAuth!;
    res.json({
      valid: true,
      keyId: auth.keyId,
      userId: auth.userId,
      scopes: auth.scopes,
      isMaster: auth.isMaster,
      rateLimitPerMin: auth.rateLimitPerMin,
      credits: creditManager.getBalance(auth.userId),
    });
  });

  app.get('/api/v1/capabilities', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    try {
      const data = await executeGatewayTool('vistaro_get_capabilities', {}, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.get('/api/v1/credits', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    try {
      const data = await executeGatewayTool('vistaro_get_credits', {}, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, ...data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/images/inspect', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(InspectImageSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_inspect_image', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/slicer/suggest', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(SuggestLayoutsSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_suggest_layouts', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/slicer/calculate', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(CalculateSlicesSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_calculate_slices', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/slicer/slice-svg', requireSlicer, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(SliceSvgSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_slice_storyboard_grid', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/motion/plan', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(PlanMotionSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_plan_motion_video', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/generations', requireGen, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(CreateGenerationSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_generate_ai_video', body, gatewayDeps, makeAuthContext(req));
      res.status(202).json({ success: true, ...data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.get('/api/v1/generations/:jobId', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    try {
      const data = await executeGatewayTool(
        'vistaro_get_generation_status',
        { jobId: req.params.jobId },
        gatewayDeps,
        makeAuthContext(req)
      );
      res.json({ success: true, data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/generations/:jobId/cancel', requireGen, async (req: AuthenticatedAgentRequest, res: Response) => {
    try {
      const data = await executeGatewayTool(
        'vistaro_cancel_generation',
        { jobId: req.params.jobId },
        gatewayDeps,
        makeAuthContext(req)
      );
      res.json({ success: true, ...data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  app.post('/api/v1/uploads/presign', requireWrite, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody(PresignUploadSchema, req.body, res);
    if (!body) return;
    try {
      const data = await executeGatewayTool('vistaro_create_presigned_upload', body, gatewayDeps, makeAuthContext(req));
      res.json({ success: true, ...data });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  const GATEWAY_TOOL_SET = new Set([
    'vistaro_get_capabilities',
    'vistaro_inspect_image',
    'vistaro_suggest_layouts',
    'vistaro_calculate_slices',
    'vistaro_slice_storyboard_grid',
    'vistaro_plan_motion_video',
    'vistaro_generate_ai_video',
    'vistaro_get_generation_status',
    'vistaro_cancel_generation',
    'vistaro_get_credits',
    'vistaro_create_presigned_upload',
    'vistaro_browser_dispatch',
  ]);

  app.post('/api/v1/tools/execute', requireRead, async (req: AuthenticatedAgentRequest, res: Response) => {
    const body = validateBody<{ tool: string; args?: Record<string, any> }>(ToolExecuteSchema, req.body, res);
    if (!body) return;

    try {
      const isDirectGatewayTool = GATEWAY_TOOL_SET.has(body.tool);
      const targetTool = isDirectGatewayTool ? body.tool : 'vistaro_browser_dispatch';
      const targetArgs = isDirectGatewayTool ? (body.args || {}) : { tool: body.tool, args: body.args || {} };
      const data = await executeGatewayTool(targetTool, targetArgs, gatewayDeps, makeAuthContext(req));
      res.json({
        success: data?.success !== false,
        tool: body.tool,
        data,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      mapGatewayErrorToHttp(res, err);
    }
  });

  return { app, creditManager, gpuQueue, apiKeyManager };
}

// Start standalone server when executed directly
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('apiServer.ts') || process.argv[1].endsWith('apiServer.js'));

if (isDirectExecution) {
  const port = Number(process.env.API_PORT || 4000);
  const { app } = createApiServer();
  app.listen(port, () => {
    telemetry.log('info', 'server', `Vistaro Production API Server listening on http://localhost:${port}`);
  });
}
