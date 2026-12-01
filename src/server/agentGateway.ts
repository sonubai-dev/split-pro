import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import JSZip from 'jszip';
import { z } from 'zod';
import type { EditorSettings, OutputFormat, SplitMode } from '../types.js';
import {
  calculateAutoSplitGrid,
  calculateSlices,
  estimateMemoryUsageMB,
  formatSliceFilename,
  generateSmartSuggestions,
} from '../lib/imageEngine.js';
import { CREATOR_PRESETS } from '../lib/presets.js';
import { validateSliceCoverage } from '../lib/splitValidation.js';

export type ImageFormatDetected = 'png' | 'jpeg' | 'webp' | 'svg' | 'unknown';

export interface ImageInspectResult {
  width: number;
  height: number;
  format: ImageFormatDetected;
  aspectRatio: string;
  estimatedRawMemoryMb: number;
  recommendedLayouts: ReturnType<typeof generateSmartSuggestions>;
}

// =========================================================================
// Shared Strict Runtime Validation Schemas (Used by REST Gateway & MCP)
// =========================================================================
export const InspectImageSchema = z
  .object({
    base64: z.string().max(15_000_000).optional(),
    url: z.string().max(2048).optional(),
    svgContent: z.string().max(2_000_000).optional(),
  })
  .refine((v) => Boolean(v.base64 || v.url || v.svgContent), {
    message: 'Provide one of svgContent, base64, or url.',
  });

export const SuggestLayoutsSchema = z.object({
  width: z.number().finite().int().min(1).max(32768),
  height: z.number().finite().int().min(1).max(32768),
  intent: z.string().max(64).optional(),
});

export const CalculateSlicesSchema = z.object({
  width: z.number().finite().int().min(1).max(32768),
  height: z.number().finite().int().min(1).max(32768),
  splitMode: z.enum(['grid', 'vertical', 'horizontal', 'custom', 'auto']).optional(),
  rows: z.number().finite().int().min(1).max(20).optional(),
  columns: z.number().finite().int().min(1).max(20).optional(),
  parts: z.number().finite().int().min(1).max(50).optional(),
  autoOrientation: z.enum(['balanced', 'vertical', 'horizontal']).optional(),
  preset: z.string().max(100).optional(),
  customVLines: z.array(z.number().finite().int().min(1).max(32768)).max(50).optional(),
  customHLines: z.array(z.number().finite().int().min(1).max(32768)).max(50).optional(),
  horizontalGap: z.number().finite().min(0).max(500).optional(),
  verticalGap: z.number().finite().min(0).max(500).optional(),
  outerMargin: z.number().finite().min(0).max(500).optional(),
  namingPrefix: z.string().max(80).optional(),
  namingPattern: z.string().max(120).optional(),
  outputFormat: z.enum(['png', 'jpeg', 'webp']).optional(),
});

export const SliceSvgSchema = z.object({
  svgContent: z.string().min(10).max(2_000_000),
  splitMode: z.enum(['grid', 'vertical', 'horizontal', 'auto']).optional(),
  rows: z.number().finite().int().min(1).max(20).optional(),
  columns: z.number().finite().int().min(1).max(20).optional(),
  parts: z.number().finite().int().min(1).max(20).optional(),
  preset: z.string().max(100).optional(),
  includeZipBase64: z.boolean().optional(),
  prefix: z.string().max(80).optional(),
});

export const PlanMotionSchema = z.object({
  slideCount: z.number().finite().int().min(1).max(30),
  fps: z.number().finite().int().min(12).max(60).optional(),
  durationPerSlide: z.number().finite().min(0.5).max(15).optional(),
  motionPreset: z
    .enum(['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'ken_burns_mix', 'none'])
    .optional(),
  zoomFactor: z.number().finite().min(1).max(5).optional(),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
});

export const CreateGenerationSchema = z.object({
  prompt: z.string().min(1).max(4000),
  negativePrompt: z.string().max(2000).optional(),
  model: z.enum(['wan-2.1-ultra', 'hunyuan-video', 'ltx-video-fast']).optional(),
  durationSeconds: z.union([z.literal(5), z.literal(10)]).optional(),
  fps: z.number().finite().int().min(12).max(60).optional(),
  seed: z.number().finite().int().min(0).max(2_147_483_647).optional(),
  keyframeStorageUrl: z.string().max(2048).optional(),
  resolution: z
    .object({
      width: z.number().finite().int().min(64).max(4096),
      height: z.number().finite().int().min(64).max(4096),
    })
    .optional(),
  cameraMotion: z
    .object({
      type: z.string().max(40),
      speed: z.number().finite().min(0).max(10),
      intensity: z.number().finite().min(0).max(10),
      curve: z.string().max(40),
    })
    .optional(),
});

export const PresignUploadSchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']),
  size: z.number().finite().int().min(1).max(50 * 1024 * 1024),
});

export const CreateKeySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  userId: z.string().min(1).max(128).optional(),
  scopes: z.array(z.enum(['mcp:read', 'mcp:write', 'slicer:write', 'generations:write', 'admin'])).max(10).optional(),
  rateLimitPerMin: z.number().finite().int().min(1).max(5000).optional(),
});

export const ToolExecuteSchema = z.object({
  tool: z.string().min(1).max(100),
  args: z.record(z.string(), z.any()).optional(),
});

const DEFAULT_GATEWAY_SETTINGS: EditorSettings = {
  splitMode: 'grid',
  autoPartsCount: 4,
  autoOrientation: 'balanced',
  rows: 2,
  columns: 2,
  verticalCount: 3,
  horizontalCount: 3,
  customVLines: [],
  customHLines: [],
  outerMargin: 0,
  horizontalGap: 0,
  verticalGap: 0,
  gapBehavior: 'spacing',
  panelOrder: 'row-by-row',
  outputFormat: 'png',
  quality: 95,
  resolutionMode: 'original',
  customScalePercent: 100,
  namingPrefix: 'vistaro_panel',
  includeGridCoordsInName: false,
  fitMode: 'original',
};

const MAX_REMOTE_IMAGE_BYTES = 5 * 1024 * 1024;
const REMOTE_FETCH_TIMEOUT_MS = 5000;
const MAX_SVG_PANELS = 64;
const MAX_SVG_EXPANDED_BYTES = 20 * 1024 * 1024;

function formatAspectRatio(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '1:1';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(Math.round(width), Math.round(height));
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
}

function stripIpv6Brackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function isPrivateOrUnsafeIp(ip: string): boolean {
  const normalized = stripIpv6Brackets(ip.toLowerCase());
  const zoneIdx = normalized.indexOf('%');
  const cleanIp = zoneIdx !== -1 ? normalized.slice(0, zoneIdx) : normalized;

  if (cleanIp.startsWith('::ffff:')) {
    return isPrivateOrUnsafeIp(cleanIp.slice(7));
  }
  if (net.isIPv4(cleanIp)) {
    const [a, b, c] = cleanIp.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::1' || cleanIp === '::' || /^0+:/.test(cleanIp)) return true;
    if (/^fe[89ab][0-9a-f]:/i.test(cleanIp)) return true; // fe80::/10 link-local
    if (/^fc[0-9a-f]{2}:|^fd[0-9a-f]{2}:/i.test(cleanIp)) return true; // fc00::/7 ULA
    if (/^ff[0-9a-f]{2}:/i.test(cleanIp)) return true; // multicast
    return false;
  }
  return true;
}

export async function validatePublicHttpUrl(
  rawUrl: string
): Promise<{ url: URL; resolvedIp: string; family: 4 | 6 }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid image URL supplied.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed for image inspection.');
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host = stripIpv6Brackets(rawHost);
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked unsafe or private network URL host: ${rawHost}`);
  }

  const ipType = net.isIP(host);
  if (ipType === 4 || ipType === 6) {
    if (isPrivateOrUnsafeIp(host)) {
      throw new Error(`Blocked unsafe or private network URL IP: ${rawHost}`);
    }
    return { url: parsed, resolvedIp: host, family: ipType };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrUnsafeIp(r.address))) {
      throw new Error(`Blocked unsafe or private network URL destination: ${host}`);
    }
    const primary = records[0];
    return {
      url: parsed,
      resolvedIp: primary.address,
      family: primary.family === 6 ? 6 : 4,
    };
  } catch (err: any) {
    if (err?.message?.startsWith('Blocked unsafe')) throw err;
    throw new Error(`Unable to resolve remote image host: ${host}`);
  }
}

/**
 * Fetches remote HTTP/HTTPS payload pinned strictly to the DNS-validated IP (prevents DNS rebinding)
 * with strict redirect rejection and hard streaming byte ceiling (no unbounded buffering).
 */
async function fetchPinnedPublicBytes(
  target: URL,
  resolvedIp: string,
  family: 4 | 6
): Promise<{ buffer: Buffer; contentType?: string }> {
  return new Promise((resolve, reject) => {
    const isHttps = target.protocol === 'https:';
    const transport = isHttps ? https : http;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: target.protocol,
        hostname: stripIpv6Brackets(target.hostname),
        port: target.port || (isHttps ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        timeout: REMOTE_FETCH_TIMEOUT_MS,
        lookup: ((_hostname: string, _opts: any, cb: any) => {
          cb(null, resolvedIp, family);
        }) as any,
        headers: {
          Host: target.host,
          'User-Agent': 'VistaroAI-Gateway-Inspector/2.0',
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          req.destroy();
          fail(new Error('Remote image URL redirects are blocked for security.'));
          return;
        }
        if (status < 200 || status >= 300) {
          req.destroy();
          fail(new Error(`Failed to fetch remote image (${status}).`));
          return;
        }

        const lenHeader = Number(res.headers['content-length'] || '0');
        if (lenHeader > MAX_REMOTE_IMAGE_BYTES) {
          req.destroy();
          fail(new Error('Remote image exceeds 5MB gateway inspection limit.'));
          return;
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;

        res.on('data', (chunk: Buffer) => {
          receivedBytes += chunk.length;
          if (receivedBytes > MAX_REMOTE_IMAGE_BYTES) {
            req.destroy();
            fail(new Error('Remote image exceeds 5MB gateway inspection limit.'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            buffer: Buffer.concat(chunks, receivedBytes),
            contentType: typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : undefined,
          });
        });

        res.on('error', (err) => fail(err));
      }
    );

    req.on('timeout', () => {
      req.destroy();
      fail(new Error('Remote image inspection timed out.'));
    });

    req.on('error', (err) => fail(err));
    req.end();
  });
}

function parseSvgDimensions(svgText: string): { width: number; height: number } | null {
  const svgTagMatch = svgText.match(/<svg\b([^>]*)>/i);
  if (!svgTagMatch) return null;
  const attrs = svgTagMatch[1];

  const viewBoxMatch = attrs.match(
    /viewBox\s*=\s*["']\s*[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*["']/i
  );
  const widthMatch = attrs.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
  const heightMatch = attrs.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);

  const width = widthMatch
    ? Math.round(Number(widthMatch[1]))
    : viewBoxMatch
    ? Math.round(Number(viewBoxMatch[1]))
    : 0;
  const height = heightMatch
    ? Math.round(Number(heightMatch[1]))
    : viewBoxMatch
    ? Math.round(Number(viewBoxMatch[2]))
    : 0;

  if (width > 0 && height > 0) {
    return { width, height };
  }
  return null;
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    const blockLen = buf.readUInt16BE(offset + 2);
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 8 < buf.length) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        return { width, height };
      }
      break;
    }
    if (blockLen < 2) break;
    offset += 2 + blockLen;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (
    chunk === 'VP8 ' &&
    buf.length >= 30 &&
    buf[23] === 0x9d &&
    buf[24] === 0x01 &&
    buf[25] === 0x2a
  ) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

/**
 * Pure Node binary & SVG dimension inspector (zero native C++ deps).
 */
export function inspectImageBuffer(buf: Buffer, mimeHint?: string): ImageInspectResult {
  let width = 0;
  let height = 0;
  let format: ImageFormatDetected = 'unknown';

  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    format = 'png';
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
  } else if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    format = 'jpeg';
    const dims = parseJpegDimensions(buf);
    if (dims) {
      width = dims.width;
      height = dims.height;
    }
  } else if (
    buf.length >= 16 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    format = 'webp';
    const dims = parseWebpDimensions(buf);
    if (dims) {
      width = dims.width;
      height = dims.height;
    }
  } else {
    const textPreview = buf.subarray(0, 4096).toString('utf8');
    if (mimeHint?.includes('svg') || textPreview.includes('<svg')) {
      const dims = parseSvgDimensions(buf.toString('utf8'));
      if (dims) {
        format = 'svg';
        width = dims.width;
        height = dims.height;
      }
    }
  }

  return {
    width,
    height,
    format,
    aspectRatio: formatAspectRatio(width, height),
    estimatedRawMemoryMb: width > 0 && height > 0 ? estimateMemoryUsageMB(width, height) : 0,
    recommendedLayouts: width > 0 && height > 0 ? generateSmartSuggestions(width, height) : [],
  };
}

export async function inspectImageSource(input: {
  base64?: string;
  url?: string;
  svgContent?: string;
}): Promise<ImageInspectResult> {
  if (input.svgContent) {
    return inspectImageBuffer(Buffer.from(input.svgContent, 'utf8'), 'image/svg+xml');
  }

  if (input.base64) {
    const commaIdx = input.base64.indexOf(',');
    const cleanB64 = commaIdx !== -1 ? input.base64.slice(commaIdx + 1) : input.base64;
    const mimeMatch = input.base64.match(/^data:([^;]+);base64,/i);
    return inspectImageBuffer(Buffer.from(cleanB64, 'base64'), mimeMatch?.[1]);
  }

  if (input.url) {
    const { url, resolvedIp, family } = await validatePublicHttpUrl(input.url);
    const { buffer, contentType } = await fetchPinnedPublicBytes(url, resolvedIp, family);
    return inspectImageBuffer(buffer, contentType);
  }

  throw new Error('Provide one of svgContent, base64, or url.');
}

/**
 * Strips scripts, foreignObject, inline event handlers, and dangerous URIs from SVG markup.
 * Rejects XML DOCTYPE/ENTITY declarations to block XXE/billion-laughs bombs.
 */
export function sanitizeSvgContent(rawSvg: string): string {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(rawSvg)) {
    throw new Error('Invalid SVG storyboard: XML DOCTYPE and ENTITY declarations are disallowed.');
  }

  let clean = rawSvg;
  clean = clean.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  clean = clean.replace(/<script\b[^>]*\/\s*>/gi, '');
  clean = clean.replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '');
  clean = clean.replace(/<foreignObject\b[^>]*\/\s*>/gi, '');
  // Strip inline on* attributes
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:, vbscript:, data:text/html URIs in href/xlink:href/src
  clean = clean.replace(
    /(\b(?:xlink:)?(?:href|src)\s*=\s*["'])\s*(?:javascript:|vbscript:|data:text\/html)/gi,
    '$1#'
  );
  return clean;
}

export function sanitizeArchiveFilename(filename: string): string {
  const base = path.posix.basename(String(filename).replace(/\\/g, '/'));
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || 'panel.svg';
}

export function suggestLayoutsHeadless(width: number, height: number, intent?: string) {
  const safeW = Math.max(1, Math.min(32768, Math.round(Number(width) || 1)));
  const safeH = Math.max(1, Math.min(32768, Math.round(Number(height) || 1)));

  let preferredParts = 3;
  let orientation: 'balanced' | 'vertical' | 'horizontal' = 'vertical';
  if (intent === 'grid_3x3' || intent === 'instagram_mosaic_9') {
    preferredParts = 9;
    orientation = 'balanced';
  } else if (intent === 'grid_2x2' || intent === 'discord_quad') {
    preferredParts = 4;
    orientation = 'balanced';
  } else if (intent === 'storyboard_vertical' || intent === 'webtoon_strip') {
    preferredParts = 4;
    orientation = 'horizontal';
  }

  const autoGrid = calculateAutoSplitGrid(safeW, safeH, preferredParts, orientation);
  const smartSuggestions = generateSmartSuggestions(safeW, safeH);

  return {
    source: {
      width: safeW,
      height: safeH,
      aspectRatio: formatAspectRatio(safeW, safeH),
      estimatedMemoryMb: estimateMemoryUsageMB(safeW, safeH),
    },
    intent: intent || 'auto',
    autoGrid,
    smartSuggestions,
    presets: CREATOR_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      description: p.description,
      settings: p.settings,
    })),
  };
}

export interface HeadlessSliceArgs {
  width: number;
  height: number;
  splitMode?: SplitMode;
  rows?: number;
  columns?: number;
  parts?: number;
  autoOrientation?: 'balanced' | 'vertical' | 'horizontal';
  preset?: string;
  customVLines?: number[];
  customHLines?: number[];
  horizontalGap?: number;
  verticalGap?: number;
  outerMargin?: number;
  namingPrefix?: string;
  namingPattern?: string;
  outputFormat?: OutputFormat;
}

export function calculateSlicesHeadless(args: HeadlessSliceArgs) {
  if (!Number.isFinite(args.width) || !Number.isFinite(args.height) || args.width < 1 || args.height < 1) {
    throw new Error('Invalid image dimensions: positive numeric width and height are required.');
  }
  if (Array.isArray(args.customVLines) && args.customVLines.length > 50) {
    throw new Error('Invalid customVLines: maximum 50 split lines permitted.');
  }
  if (Array.isArray(args.customHLines) && args.customHLines.length > 50) {
    throw new Error('Invalid customHLines: maximum 50 split lines permitted.');
  }

  const width = Math.min(32768, Math.round(args.width));
  const height = Math.min(32768, Math.round(args.height));

  const matchedPreset = args.preset
    ? CREATOR_PRESETS.find((p) => p.id === args.preset || p.name.toLowerCase() === args.preset?.toLowerCase())
    : undefined;

  const mode: SplitMode = args.splitMode || matchedPreset?.settings.splitMode || 'grid';
  const parts = Math.max(1, Math.min(50, Math.round(args.parts || 3)));

  const settings: EditorSettings = {
    ...DEFAULT_GATEWAY_SETTINGS,
    ...(matchedPreset?.settings || {}),
    splitMode: mode,
    rows: Math.max(1, Math.min(20, Math.round(args.rows || matchedPreset?.settings.rows || 2))),
    columns: Math.max(1, Math.min(20, Math.round(args.columns || matchedPreset?.settings.columns || 2))),
    verticalCount:
      mode === 'vertical'
        ? Math.max(1, Math.min(20, args.parts ?? matchedPreset?.settings.verticalCount ?? 3))
        : DEFAULT_GATEWAY_SETTINGS.verticalCount,
    horizontalCount:
      mode === 'horizontal'
        ? Math.max(1, Math.min(20, args.parts ?? matchedPreset?.settings.horizontalCount ?? 3))
        : DEFAULT_GATEWAY_SETTINGS.horizontalCount,
    autoPartsCount: mode === 'auto' ? parts : DEFAULT_GATEWAY_SETTINGS.autoPartsCount,
    autoOrientation: args.autoOrientation || DEFAULT_GATEWAY_SETTINGS.autoOrientation,
    customVLines: args.customVLines || [],
    customHLines: args.customHLines || [],
    horizontalGap: Math.max(0, args.horizontalGap ?? matchedPreset?.settings.horizontalGap ?? 0),
    verticalGap: Math.max(0, args.verticalGap ?? matchedPreset?.settings.verticalGap ?? 0),
    outerMargin: Math.max(0, args.outerMargin ?? matchedPreset?.settings.outerMargin ?? 0),
    outputFormat: args.outputFormat || matchedPreset?.settings.outputFormat || 'png',
    namingPrefix: args.namingPrefix || 'vistaro_panel',
    namingPattern: args.namingPattern,
  };

  const slices = calculateSlices(width, height, settings).map((s) => ({
    ...s,
    filename: sanitizeArchiveFilename(
      formatSliceFilename({
        pattern: settings.namingPattern,
        prefix: settings.namingPrefix,
        row: s.row,
        col: s.col,
        index: s.index,
        width: s.outputWidth,
        height: s.outputHeight,
        ext: settings.outputFormat,
      })
    ),
  }));

  const coverage = validateSliceCoverage(slices, width, height, 'Gateway Headless Slice Coverage');

  return {
    sourceWidth: width,
    sourceHeight: height,
    totalSlices: slices.length,
    coverage,
    estimatedOutputMemoryMb: estimateMemoryUsageMB(width, height),
    settings: {
      splitMode: settings.splitMode,
      rows: settings.rows,
      columns: settings.columns,
      outputFormat: settings.outputFormat,
    },
    slices,
  };
}

export async function sliceSvgStoryboardHeadless(args: {
  svgContent: string;
  splitMode?: 'grid' | 'vertical' | 'horizontal' | 'auto';
  rows?: number;
  columns?: number;
  parts?: number;
  preset?: string;
  includeZipBase64?: boolean;
  prefix?: string;
}) {
  const sanitizedSvg = sanitizeSvgContent(String(args.svgContent || ''));
  const inspected = inspectImageBuffer(Buffer.from(sanitizedSvg, 'utf8'), 'image/svg+xml');
  if (inspected.format !== 'svg' || inspected.width <= 0 || inspected.height <= 0) {
    throw new Error('Invalid SVG storyboard: explicit width/height or viewBox is required.');
  }

  const calc = calculateSlicesHeadless({
    width: inspected.width,
    height: inspected.height,
    splitMode: args.splitMode || 'grid',
    rows: args.rows,
    columns: args.columns,
    parts: args.parts,
    preset: args.preset,
    namingPrefix: args.prefix || 'storyboard_panel',
    outputFormat: 'png',
  });

  if (calc.slices.length > MAX_SVG_PANELS) {
    throw new Error(`Invalid SVG slice grid: maximum ${MAX_SVG_PANELS} panels supported for headless SVG export.`);
  }

  const svgOpenIdx = sanitizedSvg.search(/<svg\b/i);
  if (svgOpenIdx === -1) {
    throw new Error('Malformed SVG document.');
  }
  const openTagEnd = sanitizedSvg.indexOf('>', svgOpenIdx) + 1;
  const closeTagStart = sanitizedSvg.lastIndexOf('</svg>');
  const innerContent =
    closeTagStart > openTagEnd
      ? sanitizedSvg.slice(openTagEnd, closeTagStart)
      : sanitizedSvg.slice(openTagEnd);

  if (innerContent.length * calc.slices.length > MAX_SVG_EXPANDED_BYTES) {
    throw new Error('Invalid SVG storyboard: expanded multi-panel SVG payload exceeds 20MB safety ceiling.');
  }

  const panels = calc.slices.map((slice) => {
    const filename = sanitizeArchiveFilename(slice.filename.replace(/\.\w+$/, '.svg'));
    const panelSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${slice.sourceWidth}" height="${slice.sourceHeight}" viewBox="${slice.sourceX} ${slice.sourceY} ${slice.sourceWidth} ${slice.sourceHeight}">${innerContent}</svg>`;
    return {
      index: slice.index,
      row: slice.row,
      col: slice.col,
      filename,
      x: slice.sourceX,
      y: slice.sourceY,
      width: slice.sourceWidth,
      height: slice.sourceHeight,
      svg: panelSvg,
    };
  });

  let zipBase64: string | undefined;
  if (args.includeZipBase64) {
    const zip = new JSZip();
    for (const panel of panels) {
      zip.file(panel.filename, panel.svg);
    }
    zipBase64 = await zip.generateAsync({ type: 'base64' });
  }

  return {
    sourceWidth: inspected.width,
    sourceHeight: inspected.height,
    totalPanels: panels.length,
    coverageValid: calc.coverage.valid,
    panels,
    zipBase64,
  };
}

const MOTION_PRESETS = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'none'] as const;
const RESOLUTION_BY_ASPECT = new Map<'16:9' | '9:16' | '1:1' | '4:5', { width: number; height: number }>([
  ['16:9', { width: 1920, height: 1080 }],
  ['9:16', { width: 1080, height: 1920 }],
  ['1:1', { width: 1080, height: 1080 }],
  ['4:5', { width: 1080, height: 1350 }],
]);

export function planMotionVideoHeadless(args: {
  slideCount: number;
  fps?: number;
  durationPerSlide?: number;
  motionPreset?: 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'ken_burns_mix' | 'none';
  zoomFactor?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
}) {
  const slideCount = Math.max(1, Math.min(30, Math.round(args.slideCount || 3)));
  const fps = Math.max(12, Math.min(60, Math.round(args.fps || 30)));
  const durationPerSlide = Math.max(0.5, Math.min(15, Number(args.durationPerSlide || 2.5)));
  const safeZoom = Math.max(1.0, Math.min(2.5, Number.isFinite(args.zoomFactor) ? Number(args.zoomFactor) : 1.18));
  const requestedAspect = args.aspectRatio || '9:16';
  const resolution = RESOLUTION_BY_ASPECT.get(requestedAspect);
  if (!resolution) {
    throw new Error(`Invalid aspectRatio: ${requestedAspect}. Must be 16:9, 9:16, 1:1, or 4:5.`);
  }

  const slides = Array.from({ length: slideCount }, (_, idx) => {
    const preset =
      args.motionPreset === 'ken_burns_mix'
        ? MOTION_PRESETS[idx % 4]
        : args.motionPreset || 'zoom_in';
    const isZoomOut = preset === 'zoom_out';
    const zoomStart = preset === 'none' ? 1.0 : isZoomOut ? safeZoom : 1.0;
    const zoomEnd = preset === 'none' ? 1.0 : isZoomOut ? 1.0 : safeZoom;

    return {
      slideIndex: idx,
      startTimeSec: Number((idx * durationPerSlide).toFixed(2)),
      durationSec: durationPerSlide,
      motion: preset,
      zoomStart,
      zoomEnd,
      panXStart: preset === 'pan_left' ? 0.08 : preset === 'pan_right' ? -0.08 : 0,
      panXEnd: preset === 'pan_left' ? -0.08 : preset === 'pan_right' ? 0.08 : 0,
      easing: 'ease-in-out',
    };
  });

  const totalDurationSeconds = Number((slideCount * durationPerSlide).toFixed(2));
  return {
    aspectRatio: requestedAspect,
    resolution,
    fps,
    codec: 'avc1.64002a',
    totalDurationSeconds,
    totalFrames: Math.round(totalDurationSeconds * fps),
    slides,
  };
}
