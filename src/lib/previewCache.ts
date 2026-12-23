import { EditorSettings, LoadedImage, PanelSlice } from '../types';

/**
 * Lightweight in-memory LRU cache for live slice thumbnail previews.
 * Ensures switching presets (e.g. 2x3 <-> 3x3 <-> 2x2) is instant with zero lag,
 * while keeping memory strictly bounded.
 */
const MAX_CACHE_ENTRIES = 12;
const previewCache = new Map<string, PanelSlice[]>();

export function buildPreviewCacheKey(image: LoadedImage, settings: EditorSettings): string {
  const customKey =
    settings.splitMode === 'custom'
      ? `v:${settings.customVLines.join(',')}|h:${settings.customHLines.join(',')}`
      : '';
  return [
    image.url || image.name,
    image.width,
    image.height,
    settings.splitMode,
    settings.rows,
    settings.columns,
    settings.verticalCount,
    settings.horizontalCount,
    settings.outerMargin,
    settings.horizontalGap,
    settings.verticalGap,
    settings.gapBehavior,
    customKey,
  ].join('|');
}

export function getCachedPreviews(key: string): PanelSlice[] | null {
  const hit = previewCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  previewCache.delete(key);
  previewCache.set(key, hit);
  return hit;
}

export function setCachedPreviews(key: string, panels: PanelSlice[]): void {
  if (previewCache.has(key)) {
    previewCache.delete(key);
  }
  previewCache.set(key, panels);
  while (previewCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = previewCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = previewCache.get(oldestKey);
    if (evicted) {
      for (const p of evicted) {
        if (p.blobUrl && p.blobUrl.startsWith('blob:')) {
          URL.revokeObjectURL(p.blobUrl);
        }
      }
    }
    previewCache.delete(oldestKey);
  }
}

export function clearPreviewCache(): void {
  previewCache.forEach((panels) => {
    for (const p of panels) {
      if (p.blobUrl && p.blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(p.blobUrl);
      }
    }
  });
  previewCache.clear();
}

/**
 * Generates fast, low-memory JPEG thumbnail previews (max 360px per panel)
 * off the full-res pipeline so the right Export drawer fills instantaneously
 * without blocking mobile or desktop UI.
 */
export async function generateFastThumbnails(
  image: LoadedImage,
  slices: Omit<PanelSlice, 'blob' | 'blobUrl' | 'sizeBytes'>[],
  maxThumbWidth: number = 360
): Promise<PanelSlice[]> {
  const drawable = image.imgElement || image.imageBitmap;
  if (!drawable || slices.length === 0) return [];

  const results: PanelSlice[] = [];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return [];

  for (const slice of slices) {
    const scale = Math.min(1, maxThumbWidth / Math.max(1, slice.sourceWidth));
    const tw = Math.max(1, Math.round(slice.sourceWidth * scale));
    const th = Math.max(1, Math.round(slice.sourceHeight * scale));
    canvas.width = tw;
    canvas.height = th;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(
      drawable as CanvasImageSource,
      slice.sourceX,
      slice.sourceY,
      slice.sourceWidth,
      slice.sourceHeight,
      0,
      0,
      tw,
      th
    );

    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/jpeg', 0.78)
    );
    if (!blob) continue;
    const blobUrl = URL.createObjectURL(blob);
    results.push({
      ...slice,
      blob,
      blobUrl,
      sizeBytes: blob.size,
    });
  }

  return results;
}
