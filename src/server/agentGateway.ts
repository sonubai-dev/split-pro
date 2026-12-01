import dns from 'node:dns/promises';
import net from 'node:net';
import JSZip from 'jszip';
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

function formatAspectRatio(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '1:1';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(Math.round(width), Math.round(height));
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
}

function isPrivateOrUnsafeIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrUnsafeIp(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const octets = normalized.split('.').map(Number);
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid image URL supplied.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed for image inspection.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked unsafe or private network URL host: ${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrUnsafeIp(host)) {
      throw new Error(`Blocked unsafe or private network URL IP: ${host}`);
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrUnsafeIp(r.address))) {
      throw new Error(`Blocked unsafe or private network URL destination: ${host}`);
    }
  } catch (err: any) {
    if (err?.message?.startsWith('Blocked unsafe')) throw err;
    throw new Error(`Unable to resolve remote image host: ${host}`);
  }

  return parsed;
}

function parseSvgDimensions(svgText: string): { width: number; height: number } | null {
  const svgTagMatch = svgText.match(/<svg\b([^>]*)>/i);
  if (!svgTagMatch) return null;
  const attrs = svgTagMatch[1];

  const viewBoxMatch = attrs.match(/viewBox\s*=\s*["']\s*[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*["']/i);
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
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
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
  if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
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

  // PNG: signature + IHDR at byte 16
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
    const safeUrl = await validatePublicHttpUrl(input.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        redirect: 'error',
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch remote image (${res.status}).`);
      }
      const lenHeader = Number(res.headers.get('content-length') || '0');
      if (lenHeader > MAX_REMOTE_IMAGE_BYTES) {
        throw new Error('Remote image exceeds 5MB gateway inspection limit.');
      }
      const arr = await res.arrayBuffer();
      if (arr.byteLength > MAX_REMOTE_IMAGE_BYTES) {
        throw new Error('Remote image exceeds 5MB gateway inspection limit.');
      }
      const contentType = res.headers.get('content-type') || undefined;
      return inspectImageBuffer(Buffer.from(arr), contentType);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Provide one of svgContent, base64, or url.');
}

export function suggestLayoutsHeadless(
  width: number,
  height: number,
  intent?: string
) {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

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
  const width = Math.max(1, Math.round(args.width));
  const height = Math.max(1, Math.round(args.height));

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
    filename: formatSliceFilename({
      pattern: settings.namingPattern,
      prefix: settings.namingPrefix,
      row: s.row,
      col: s.col,
      index: s.index,
      width: s.outputWidth,
      height: s.outputHeight,
      ext: settings.outputFormat,
    }),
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
  const inspected = inspectImageBuffer(Buffer.from(args.svgContent, 'utf8'), 'image/svg+xml');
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

  const openTagMatch = args.svgContent.match(/<svg\b([^>]*)>/i);
  if (!openTagMatch) {
    throw new Error('Malformed SVG document.');
  }
  const openTagEnd = args.svgContent.indexOf('>') + 1;
  const closeTagStart = args.svgContent.lastIndexOf('</svg>');
  const innerContent =
    closeTagStart > openTagEnd
      ? args.svgContent.slice(openTagEnd, closeTagStart)
      : args.svgContent.slice(openTagEnd);

  const panels = calc.slices.map((slice) => {
    const filename = slice.filename.replace(/\.\w+$/, '.svg');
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
  const aspectRatio = args.aspectRatio || '9:16';

  const resolutionMap: Record<'16:9' | '9:16' | '1:1' | '4:5', { width: number; height: number }> = {
    '16:9': { width: 1920, height: 1080 },
    '9:16': { width: 1080, height: 1920 },
    '1:1': { width: 1080, height: 1080 },
    '4:5': { width: 1080, height: 1350 },
  };
  const resolution = resolutionMap[aspectRatio] || resolutionMap['9:16'];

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
    aspectRatio,
    resolution,
    fps,
    codec: 'avc1.64002a',
    totalDurationSeconds,
    totalFrames: Math.round(totalDurationSeconds * fps),
    slides,
  };
}
