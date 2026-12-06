import { PanelSlice } from '../types';
import { SlideMotion, VideoAspectRatio } from '../video/types';

export interface HandoffSlideSpec {
  id: string;
  name: string;
  blob?: Blob;
  width: number;
  height: number;
  motion: SlideMotion;
  included: boolean;
}

const HANDOFF_MOTIONS: SlideMotion[] = ['push_in', 'slide_right', 'parallax_left', 'slide_left'];

/**
 * Infers the best default video aspect ratio from a batch of sliced panels.
 */
export function inferVideoAspectRatioFromPanels(
  panels: Pick<PanelSlice, 'outputWidth' | 'outputHeight'>[]
): VideoAspectRatio {
  if (!panels || panels.length === 0) return '9:16';

  let ratioSum = 0;
  let validCount = 0;
  for (const p of panels) {
    const w = p.outputWidth || 0;
    const h = p.outputHeight || 0;
    if (w > 0 && h > 0) {
      ratioSum += w / h;
      validCount++;
    }
  }

  if (validCount === 0) return '9:16';
  const avgRatio = ratioSum / validCount;
  if (avgRatio < 0.85) return '9:16';
  if (avgRatio > 1.25) return '16:9';
  return '1:1';
}

/**
 * Maps sliced panels to deterministic Motion Video Studio slide descriptors
 * with alternating Rendy-style camera motion presets.
 */
export function buildHandoffSlideSpecs(panels: PanelSlice[]): HandoffSlideSpec[] {
  return panels.map((p, idx) => ({
    id: p.id,
    name: p.customName || p.filename || `Panel ${idx + 1}`,
    blob: p.blob,
    width: p.outputWidth || 1080,
    height: p.outputHeight || 1920,
    motion: HANDOFF_MOTIONS[idx % HANDOFF_MOTIONS.length],
    included: true,
  }));
}
