import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { z } from 'zod';
import {
  ApiKeyManager,
  ApiKeyScope,
  authenticateAgentRequest,
  DEFAULT_USER_KEY_SCOPES,
} from './apiKeyService.js';
import {
  calculateSlicesHeadless,
  inspectImageSource,
  planMotionVideoHeadless,
  sliceSvgStoryboardHeadless,
  suggestLayoutsHeadless,
} from './agentGateway.js';
import {
  DistributedGpuQueue,
  GpuWorkerJobPayload,
  ProductionCreditManager,
} from './gpuWorkerPipeline.js';
import { evaluatePromptSafety, sanitizeNegativePrompt } from './promptSafetyGuard.js';
import { telemetry } from './observability.js';
import { CREATOR_PRESETS } from '../lib/presets.js';

export interface McpGatewayDeps {
  apiKeyManager: ApiKeyManager;
  creditManager: ProductionCreditManager;
  gpuQueue: DistributedGpuQueue;
  gpuWebhookSecret: string;
  allowPublicDemo?: boolean;
  dispatchToBrowser?: (tool: string, args: Record<string, any>) => Promise<any>;
  broadcastSseEvent?: (eventName: string, payload: Record<string, any>) => void;
  getOpenApiSpec?: (serverUrl: string) => Record<string, any>;
}

export interface GatewayExecutionContext {
  userId: string;
  scopes: ApiKeyScope[];
  keyId: string;
  baseUrl?: string;
}

export const SUPPORTED_AI_VIDEO_MODELS = [
  { id: 'wan-2.1-ultra', label: 'Wan 2.1 Ultra (Recommended)', credits5s: 15, credits10s: 30 },
  { id: 'hunyuan-video', label: 'Hunyuan Video Cinema', credits5s: 15, credits10s: 30 },
  { id: 'ltx-video-fast', label: 'LTX Video Fast', credits5s: 15, credits10s: 30 },
] as const;

function assertScope(
  deps: McpGatewayDeps,
  context: GatewayExecutionContext,
  requiredScope: ApiKeyScope
): void {
  if (!deps.apiKeyManager.hasScope(context.scopes, requiredScope)) {
    throw new Error(`Forbidden: API key lacks required '${requiredScope}' scope.`);
  }
}

export async function executeGatewayTool(
  toolName: string,
  args: Record<string, any>,
  deps: McpGatewayDeps,
  context: GatewayExecutionContext
): Promise<any> {
  const safeArgs = args || {};

  switch (toolName) {
    case 'vistaro_get_capabilities': {
      assertScope(deps, context, 'mcp:read');
      return {
        service: 'VistaroAI Universal MCP & Agent API Gateway',
        version: '2.0.0',
        userId: context.userId,
        scopes: context.scopes,
        credits: deps.creditManager.getBalance(context.userId),
        headlessCapable: true,
        browserBridgeAttached: Boolean(deps.dispatchToBrowser),
        presets: CREATOR_PRESETS.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
        })),
        models: SUPPORTED_AI_VIDEO_MODELS,
      };
    }

    case 'vistaro_inspect_image': {
      assertScope(deps, context, 'mcp:read');
      return inspectImageSource({
        base64: safeArgs.base64,
        url: safeArgs.url,
        svgContent: safeArgs.svgContent,
      });
    }

    case 'vistaro_suggest_layouts': {
      assertScope(deps, context, 'mcp:read');
      return suggestLayoutsHeadless(
        Number(safeArgs.width) || 1920,
        Number(safeArgs.height) || 1080,
        safeArgs.intent
      );
    }

    case 'vistaro_calculate_slices': {
      assertScope(deps, context, 'mcp:read');
      return calculateSlicesHeadless({
        width: Number(safeArgs.width),
        height: Number(safeArgs.height),
        splitMode: safeArgs.splitMode,
        rows: safeArgs.rows,
        columns: safeArgs.columns,
        parts: safeArgs.parts,
        autoOrientation: safeArgs.autoOrientation,
        preset: safeArgs.preset,
        customVLines: safeArgs.customVLines,
        customHLines: safeArgs.customHLines,
        horizontalGap: safeArgs.horizontalGap,
        verticalGap: safeArgs.verticalGap,
        outerMargin: safeArgs.outerMargin,
        namingPrefix: safeArgs.namingPrefix,
        namingPattern: safeArgs.namingPattern,
        outputFormat: safeArgs.outputFormat,
      });
    }

    case 'vistaro_slice_storyboard_grid': {
      assertScope(deps, context, 'slicer:write');
      return sliceSvgStoryboardHeadless({
        svgContent: String(safeArgs.svgContent || ''),
        splitMode: safeArgs.splitMode,
        rows: safeArgs.rows,
        columns: safeArgs.columns,
        parts: safeArgs.parts,
        preset: safeArgs.preset,
        includeZipBase64: Boolean(safeArgs.includeZipBase64),
        prefix: safeArgs.prefix,
      });
    }

    case 'vistaro_plan_motion_video': {
      assertScope(deps, context, 'mcp:read');
      return planMotionVideoHeadless({
        slideCount: Number(safeArgs.slideCount || 3),
        fps: safeArgs.fps,
        durationPerSlide: safeArgs.durationPerSlide,
        motionPreset: safeArgs.motionPreset,
        zoomFactor: safeArgs.zoomFactor,
        aspectRatio: safeArgs.aspectRatio,
      });
    }

    case 'vistaro_generate_ai_video': {
      assertScope(deps, context, 'generations:write');
      const prompt = String(safeArgs.prompt || '');
      const negativePrompt = safeArgs.negativePrompt ? String(safeArgs.negativePrompt) : undefined;
      const safety = evaluatePromptSafety(prompt, negativePrompt);
      if (!safety.allowed) {
        telemetry.recordSafetyBlock();
        throw new Error(`Prompt rejected by safety guard: ${safety.reason}`);
      }

      const durationSeconds = safeArgs.durationSeconds === 10 ? 10 : 5;
      const cost = durationSeconds === 10 ? 30 : 15;
      const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const model = String(safeArgs.model || 'wan-2.1-ultra');
      const resolution = safeArgs.resolution || { width: 1920, height: 1080 };
      const cameraMotion = safeArgs.cameraMotion || {
        type: 'dolly_in',
        speed: 1.0,
        intensity: 1.0,
        curve: 'ease-in-out',
      };
      const callbackBase = (process.env.APP_URL || 'http://localhost:4001').replace(/\/+$/, '');

      const payload: GpuWorkerJobPayload = {
        jobId,
        userId: context.userId,
        model,
        prompt: safety.sanitizedPrompt,
        negativePrompt: sanitizeNegativePrompt(negativePrompt),
        seed:
          typeof safeArgs.seed === 'number'
            ? safeArgs.seed
            : Math.floor(Math.random() * 900000) + 100000,
        steps: 30,
        cfgScale: 7.0,
        cameraMotion,
        keyframeStorageUrl: safeArgs.keyframeStorageUrl,
        resolution,
        durationSeconds,
        fps: typeof safeArgs.fps === 'number' ? safeArgs.fps : 30,
        webhookCallbackUrl: `${callbackBase}/api/webhooks/gpu`,
        webhookSecret: deps.gpuWebhookSecret,
      };

      const enqueueResult = deps.gpuQueue.enqueueJob(payload, cost);
      if (!enqueueResult.success) {
        throw new Error(enqueueResult.error || 'Failed to enqueue generation job.');
      }

      telemetry.recordJobSubmitted(cost);
      deps.broadcastSseEvent?.('job_queued', {
        jobId,
        userId: context.userId,
        model,
        queuePosition: deps.gpuQueue.getQueueLength(),
        creditsRemaining: deps.creditManager.getBalance(context.userId),
      });

      return {
        jobId,
        status: 'queued',
        userId: context.userId,
        model,
        creditCost: cost,
        creditsRemaining: deps.creditManager.getBalance(context.userId),
        queueDepth: deps.gpuQueue.getQueueLength(),
        streamUrl: `${callbackBase}/api/generations/stream?jobId=${encodeURIComponent(jobId)}`,
      };
    }

    case 'vistaro_get_generation_status': {
      assertScope(deps, context, 'mcp:read');
      const jobId = String(safeArgs.jobId || '');
      const rec = deps.gpuQueue.getJobStatus(jobId);
      if (!rec) {
        throw new Error(`Generation job '${jobId}' not found.`);
      }
      if (rec.userId !== context.userId && !deps.apiKeyManager.hasScope(context.scopes, 'admin')) {
        throw new Error('Forbidden: job belongs to a different user.');
      }
      return rec;
    }

    case 'vistaro_cancel_generation': {
      assertScope(deps, context, 'generations:write');
      const jobId = String(safeArgs.jobId || '');
      const rec = deps.gpuQueue.getJobStatus(jobId);
      if (!rec) {
        throw new Error(`Generation job '${jobId}' not found.`);
      }
      if (rec.userId !== context.userId && !deps.apiKeyManager.hasScope(context.scopes, 'admin')) {
        throw new Error('Forbidden: job belongs to a different user.');
      }
      const res = deps.gpuQueue.cancelJob(jobId);
      if (!res.cancelled) {
        throw new Error(`Job '${jobId}' could not be cancelled (already finished).`);
      }
      return {
        cancelled: true,
        jobId,
        refundedCredits: res.refunded,
        creditsRemaining: deps.creditManager.getBalance(context.userId),
      };
    }

    case 'vistaro_get_credits': {
      assertScope(deps, context, 'mcp:read');
      return {
        userId: context.userId,
        credits: deps.creditManager.getBalance(context.userId),
      };
    }

    case 'vistaro_create_presigned_upload': {
      assertScope(deps, context, 'mcp:write');
      const fileName = String(safeArgs.fileName || '');
      const mimeType = String(safeArgs.mimeType || '');
      const size = Number(safeArgs.size || 0);
      const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']);
      if (!fileName || !allowed.has(mimeType) || size <= 0 || size > 50 * 1024 * 1024) {
        throw new Error('Valid fileName, supported image/video mimeType, and size (<= 50MB) are required.');
      }
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '');
      const fileKey = `uploads/generative/${Date.now()}-${crypto.randomBytes(4).toString('hex')}_${safeName}`;
      const bucketHost = process.env.R2_PUBLIC_HOST || 'https://storage.vistaro.io';
      return {
        uploadUrl: `${bucketHost}/signed-put/${fileKey}?X-Amz-Expires=300`,
        fileKey,
        publicUrl: `${bucketHost}/${fileKey}`,
        headers: { 'Content-Type': mimeType },
      };
    }

    case 'vistaro_browser_dispatch': {
      assertScope(deps, context, 'mcp:write');
      const browserTool = String(safeArgs.tool || '');
      if (!browserTool) {
        throw new Error('tool parameter is required for vistaro_browser_dispatch.');
      }
      if (!deps.dispatchToBrowser) {
        return {
          success: false,
          status: 'bridge_unavailable_in_serverless',
          message:
            'Live browser WebSocket bridge is inactive in stateless HTTP mode. Use headless MCP tools (vistaro_calculate_slices, vistaro_slice_storyboard_grid, vistaro_plan_motion_video, vistaro_generate_ai_video) or run local `npm run mcp`.',
        };
      }
      return deps.dispatchToBrowser(browserTool, safeArgs.args || {});
    }

    default:
      throw new Error(`Unknown Vistaro gateway tool: '${toolName}'.`);
  }
}

function makeToolResponder(
  toolName: string,
  deps: McpGatewayDeps,
  context: GatewayExecutionContext
) {
  return async (args: any) => {
    try {
      const result = await executeGatewayTool(toolName, args, deps, context);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: err?.message || 'Tool execution failed.' }],
      };
    }
  };
}

export function createVistaroMcpServer(
  deps: McpGatewayDeps,
  context: GatewayExecutionContext = {
    userId: 'user_default',
    scopes: [...DEFAULT_USER_KEY_SCOPES],
    keyId: 'default',
  }
): McpServer {
  const server = new McpServer({
    name: 'vistaro-ai-gateway',
    version: '2.0.0',
  });

  server.registerTool(
    'vistaro_get_capabilities',
    {
      description:
        'Discover VistaroAI gateway capabilities, available creator presets, AI video models, and authenticated credit balance.',
      inputSchema: {},
    },
    makeToolResponder('vistaro_get_capabilities', deps, context)
  );

  server.registerTool(
    'vistaro_inspect_image',
    {
      description:
        'Inspect a storyboard or artwork image (via base64 data URI, SVG XML string, or public HTTP/HTTPS URL) to obtain dimensions, format, aspect ratio, memory footprint, and layout suggestions.',
      inputSchema: {
        base64: z.string().optional().describe('Base64 image payload or data URI'),
        url: z.string().optional().describe('Public HTTPS/HTTP URL to inspect'),
        svgContent: z.string().optional().describe('Raw SVG XML markup string'),
      },
    },
    makeToolResponder('vistaro_inspect_image', deps, context)
  );

  server.registerTool(
    'vistaro_suggest_layouts',
    {
      description:
        'Compute recommended carousel, mosaic, and storyboard slicing layouts for given pixel dimensions and publishing intent.',
      inputSchema: {
        width: z.number().min(1).describe('Source image width in pixels'),
        height: z.number().min(1).describe('Source image height in pixels'),
        intent: z
          .enum([
            'instagram_carousel',
            'instagram_mosaic_9',
            'grid_3x3',
            'grid_2x2',
            'storyboard_horizontal',
            'storyboard_vertical',
            'webtoon_strip',
            'discord_quad',
          ])
          .optional()
          .describe('Target social layout intent'),
      },
    },
    makeToolResponder('vistaro_suggest_layouts', deps, context)
  );

  server.registerTool(
    'vistaro_calculate_slices',
    {
      description:
        'Run VistaroAI lossless sub-pixel slicing engine headlessly for exact pixel coordinates, filenames, and zero-gap coverage audit.',
      inputSchema: {
        width: z.number().min(1).describe('Source image width in pixels'),
        height: z.number().min(1).describe('Source image height in pixels'),
        splitMode: z
          .enum(['grid', 'vertical', 'horizontal', 'custom', 'auto'])
          .optional()
          .describe('Slicing strategy'),
        rows: z.number().min(1).max(20).optional().describe('Rows when splitMode=grid'),
        columns: z.number().min(1).max(20).optional().describe('Columns when splitMode=grid'),
        parts: z
          .number()
          .min(1)
          .max(50)
          .optional()
          .describe('Slice count when splitMode=vertical|horizontal|auto'),
        autoOrientation: z
          .enum(['balanced', 'vertical', 'horizontal'])
          .optional()
          .describe('Orientation bias when splitMode=auto'),
        preset: z.string().optional().describe('Optional preset ID (e.g. instagram-carousel-3)'),
        customVLines: z
          .array(z.number().min(1))
          .max(50)
          .optional()
          .describe('Custom X pixel split coordinates when splitMode=custom'),
        customHLines: z
          .array(z.number().min(1))
          .max(50)
          .optional()
          .describe('Custom Y pixel split coordinates when splitMode=custom'),
        horizontalGap: z.number().min(0).optional().describe('Horizontal gap in px'),
        verticalGap: z.number().min(0).optional().describe('Vertical gap in px'),
        outerMargin: z.number().min(0).optional().describe('Outer inset margin in px'),
        namingPrefix: z.string().optional().describe('Panel filename prefix'),
        namingPattern: z.string().optional().describe('Dynamic token pattern like "{prefix}_r{pad_row}_c{pad_col}"'),
        outputFormat: z.enum(['png', 'jpeg', 'webp']).optional().describe('Target format extension'),
      },
    },
    makeToolResponder('vistaro_calculate_slices', deps, context)
  );

  server.registerTool(
    'vistaro_slice_storyboard_grid',
    {
      description:
        'Slice an SVG storyboard markup into individual standalone numbered SVG panels and optionally bundle them as a base64 ZIP archive.',
      inputSchema: {
        svgContent: z.string().describe('Full SVG storyboard XML content'),
        splitMode: z.enum(['grid', 'vertical', 'horizontal', 'auto']).optional(),
        rows: z.number().min(1).max(20).optional(),
        columns: z.number().min(1).max(20).optional(),
        parts: z.number().min(1).max(20).optional(),
        preset: z.string().optional(),
        includeZipBase64: z.boolean().optional().describe('Bundle sliced SVGs into ZIP base64 payload'),
        prefix: z.string().optional().describe('Filename prefix for exported panels'),
      },
    },
    makeToolResponder('vistaro_slice_storyboard_grid', deps, context)
  );

  server.registerTool(
    'vistaro_plan_motion_video',
    {
      description:
        'Generate a clamped Ken Burns motion reel timeline specification (zoom, pan, easing, frame totals) ready for Vistaro Motion Studio or WebCodecs encoding.',
      inputSchema: {
        slideCount: z.number().min(1).max(30).describe('Number of panel slides'),
        fps: z.number().min(12).max(60).optional().describe('Frames per second (default 30)'),
        durationPerSlide: z.number().min(0.5).max(15).optional().describe('Seconds per slide'),
        motionPreset: z
          .enum(['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'ken_burns_mix', 'none'])
          .optional(),
        zoomFactor: z.number().min(1).max(5).optional().describe('Peak zoom multiplier (clamped 1.0-2.5)'),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
      },
    },
    makeToolResponder('vistaro_plan_motion_video', deps, context)
  );

  server.registerTool(
    'vistaro_generate_ai_video',
    {
      description:
        'Submit an AI video generation job through the safety guard and distributed GPU queue, atomically debiting credits from the API key owner.',
      inputSchema: {
        prompt: z.string().min(3).describe('Visual motion prompt for AI video rendering'),
        negativePrompt: z.string().optional().describe('Elements to avoid'),
        model: z.enum(['wan-2.1-ultra', 'hunyuan-video', 'ltx-video-fast']).optional(),
        durationSeconds: z.union([z.literal(5), z.literal(10)]).optional(),
        fps: z.number().min(12).max(60).optional(),
        seed: z.number().optional(),
        keyframeStorageUrl: z.string().optional().describe('Optional reference keyframe asset URL'),
      },
    },
    makeToolResponder('vistaro_generate_ai_video', deps, context)
  );

  server.registerTool(
    'vistaro_get_generation_status',
    {
      description: 'Check live status, progress percent, and output media URL of an AI video generation job.',
      inputSchema: {
        jobId: z.string().describe('Job identifier returned by vistaro_generate_ai_video'),
      },
    },
    makeToolResponder('vistaro_get_generation_status', deps, context)
  );

  server.registerTool(
    'vistaro_cancel_generation',
    {
      description: 'Cancel an active or queued AI video generation job and refund credits atomically.',
      inputSchema: {
        jobId: z.string().describe('Job identifier to cancel'),
      },
    },
    makeToolResponder('vistaro_cancel_generation', deps, context)
  );

  server.registerTool(
    'vistaro_get_credits',
    {
      description: 'Retrieve the current AI generation credit balance for the authenticated API key owner.',
      inputSchema: {},
    },
    makeToolResponder('vistaro_get_credits', deps, context)
  );

  server.registerTool(
    'vistaro_create_presigned_upload',
    {
      description: 'Create a signed direct-to-storage upload PUT contract for keyframe images or reference videos.',
      inputSchema: {
        fileName: z.string().describe('Filename e.g. storyboard_panel_1.png'),
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']),
        size: z.number().min(1).describe('Payload byte length'),
      },
    },
    makeToolResponder('vistaro_create_presigned_upload', deps, context)
  );

  server.registerTool(
    'vistaro_browser_dispatch',
    {
      description:
        'Forward a live studio canvas command (set_grid, load_sample, detect_borders, export_zip, render_video) to a connected Vistaro browser tab.',
      inputSchema: {
        tool: z.string().describe('Browser studio tool name e.g. set_grid or load_sample'),
        args: z.record(z.string(), z.any()).optional().describe('Tool argument payload'),
      },
    },
    makeToolResponder('vistaro_browser_dispatch', deps, context)
  );

  server.registerResource(
    'vistaro-presets',
    'vistaro://presets',
    { mimeType: 'application/json', description: 'Built-in Vistaro creator slicing presets' },
    async () => ({
      contents: [
        {
          uri: 'vistaro://presets',
          mimeType: 'application/json',
          text: JSON.stringify(CREATOR_PRESETS, null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'vistaro-models',
    'vistaro://models',
    { mimeType: 'application/json', description: 'Supported VistaroAI GPU video generation models' },
    async () => ({
      contents: [
        {
          uri: 'vistaro://models',
          mimeType: 'application/json',
          text: JSON.stringify(SUPPORTED_AI_VIDEO_MODELS, null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'vistaro-openapi',
    'vistaro://openapi',
    { mimeType: 'application/json', description: 'VistaroAI OpenAPI 3.1.0 gateway schema' },
    async () => ({
      contents: [
        {
          uri: 'vistaro://openapi',
          mimeType: 'application/json',
          text: JSON.stringify(
            deps.getOpenApiSpec?.(context.baseUrl || 'http://localhost:4001') || {},
            null,
            2
          ),
        },
      ],
    })
  );

  server.registerPrompt(
    'storyboard_to_carousel',
    {
      description: 'Guide an AI agent through turning a multi-panel storyboard image into an Instagram seamless swipe carousel.',
      argsSchema: {
        width: z.string().describe('Source storyboard pixel width'),
        height: z.string().describe('Source storyboard pixel height'),
        slides: z.string().optional().describe('Desired slide count (default 3)'),
      },
    },
    ({ width, height, slides }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use vistaro_suggest_layouts and vistaro_calculate_slices for a ${width}x${height} storyboard divided seamlessly into ${slides || '3'} vertical Instagram carousel panels (splitMode: "vertical"). Verify coverage.valid === true.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    'storyboard_to_reel',
    {
      description: 'Plan a vertical 9:16 Ken Burns motion reel and optionally trigger AI video synthesis.',
      argsSchema: {
        slideCount: z.string().describe('Number of sliced panels'),
        theme: z.string().describe('Visual aesthetic and motion style'),
      },
    },
    ({ slideCount, theme }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call vistaro_plan_motion_video with slideCount=${slideCount}, aspectRatio="9:16", motionPreset="ken_burns_mix", then generate a motion reel matching this theme: ${theme}.`,
          },
        },
      ],
    })
  );

  return server;
}

function resolveRequestBaseUrl(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    return configuredAppUrl.replace(/\/+$/, '');
  }
  const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const proto = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  const host = req.get('host') || 'localhost:4001';
  return `${proto}://${host}`;
}

/**
 * Mounts both modern MCP Streamable HTTP (`/api/mcp`) and legacy MCP SSE (`/api/mcp/sse` + `/api/mcp/message`)
 * routes directly onto Express (`src/server/apiServer.ts` and Vercel `/api/index`).
 */
export function mountMcpRoutes(app: Express, deps: McpGatewayDeps): void {
  const allowPublicDemo = deps.allowPublicDemo ?? process.env.VISTARO_PUBLIC_DEMO === 'true';
  const sseTransports = new Map<
    string,
    { transport: SSEServerTransport; userId: string }
  >();

  // 1. Modern MCP Streamable HTTP (POST/GET/DELETE /api/mcp)
  app.post('/api/mcp', async (req: Request, res: Response) => {
    const auth = await authenticateAgentRequest(req, res, deps.apiKeyManager, {
      requiredScope: 'mcp:read',
      allowPublicDemo,
    });
    if (!auth) return;

    // Normalize Accept header so lightweight HTTP clients don't hit 406
    const rawAccept = String(req.headers.accept || '');
    if (!rawAccept.includes('application/json') || !rawAccept.includes('text/event-stream')) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    const server = createVistaroMcpServer(deps, {
      userId: auth.userId,
      scopes: auth.scopes,
      keyId: auth.keyId,
      baseUrl: resolveRequestBaseUrl(req),
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req as any, res, req.body);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: err?.message || 'Internal MCP gateway error' },
          id: null,
        });
      }
    }
  });

  app.get('/api/mcp', async (req: Request, res: Response) => {
    const auth = await authenticateAgentRequest(req, res, deps.apiKeyManager, {
      requiredScope: 'mcp:read',
      allowPublicDemo,
    });
    if (!auth) return;
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless Streamable HTTP MCP accepts POST JSON-RPC calls. For legacy SSE streams, connect to GET /api/mcp/sse.',
      },
      id: null,
    });
  });

  app.delete('/api/mcp', async (req: Request, res: Response) => {
    const auth = await authenticateAgentRequest(req, res, deps.apiKeyManager, {
      requiredScope: 'mcp:read',
      allowPublicDemo,
    });
    if (!auth) return;
    res.status(200).json({ closed: true });
  });

  // 2. Legacy MCP SSE Transport (GET /api/mcp/sse + POST /api/mcp/message)
  app.get('/api/mcp/sse', async (req: Request, res: Response) => {
    const auth = await authenticateAgentRequest(req, res, deps.apiKeyManager, {
      requiredScope: 'mcp:read',
      allowPublicDemo,
    });
    if (!auth) return;

    const transport = new SSEServerTransport('/api/mcp/message', res);
    sseTransports.set(transport.sessionId, { transport, userId: auth.userId });

    const server = createVistaroMcpServer(deps, {
      userId: auth.userId,
      scopes: auth.scopes,
      keyId: auth.keyId,
      baseUrl: resolveRequestBaseUrl(req),
    });

    res.on('close', () => {
      sseTransports.delete(transport.sessionId);
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
    } catch (err: any) {
      sseTransports.delete(transport.sessionId);
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'SSE connection error' });
      }
    }
  });

  app.post('/api/mcp/message', async (req: Request, res: Response) => {
    const auth = await authenticateAgentRequest(req, res, deps.apiKeyManager, {
      requiredScope: 'mcp:read',
      allowPublicDemo,
    });
    if (!auth) return;

    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const session = sseTransports.get(sessionId);
    if (!session) {
      res.status(404).json({
        error: 'Session not found',
        message: `No active SSE MCP session found for sessionId '${sessionId}'.`,
      });
      return;
    }

    if (session.userId !== auth.userId && !auth.isMaster) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'SSE session does not belong to the authenticated API key.',
      });
      return;
    }

    try {
      await session.transport.handlePostMessage(req as any, res, req.body);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(400).json({ error: err?.message || 'Invalid MCP SSE message payload.' });
      }
    }
  });
}
