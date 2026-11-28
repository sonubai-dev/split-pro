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

export interface ApiServerConfig {
  gpuWebhookSecret?: string;
  billingWebhookSecret?: string;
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
      methods: ['GET', 'POST', 'OPTIONS'],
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

  return { app, creditManager, gpuQueue };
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
