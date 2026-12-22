import { CaptionPosition, VideoAspectRatio } from './types';

export type SafeZonePlatform = 'none' | 'instagram_reels' | 'tiktok' | 'youtube_shorts';

export interface SafeZoneMargins {
  platform: SafeZonePlatform;
  label: string;
  topRatio: number;
  bottomRatio: number;
  rightRatio: number;
  leftRatio: number;
}

/**
 * Returns platform HUD occlusion margins (as ratios 0..1 of frame width/height)
 * so creators can keep hooks, logos, and captions clear of social UI chrome.
 */
export function getSafeZoneMargins(
  platform: SafeZonePlatform,
  aspectRatio: VideoAspectRatio
): SafeZoneMargins {
  if (platform === 'none') {
    return { platform: 'none', label: 'Off', topRatio: 0, bottomRatio: 0, rightRatio: 0, leftRatio: 0 };
  }

  const isVertical = aspectRatio === '9:16';
  switch (platform) {
    case 'instagram_reels':
      return {
        platform,
        label: 'IG Reels',
        topRatio: isVertical ? 0.14 : 0.08,
        bottomRatio: isVertical ? 0.28 : 0.18,
        rightRatio: isVertical ? 0.15 : 0.1,
        leftRatio: 0.05,
      };
    case 'tiktok':
      return {
        platform,
        label: 'TikTok',
        topRatio: isVertical ? 0.12 : 0.08,
        bottomRatio: isVertical ? 0.30 : 0.2,
        rightRatio: isVertical ? 0.16 : 0.11,
        leftRatio: 0.05,
      };
    case 'youtube_shorts':
      return {
        platform,
        label: 'YT Shorts',
        topRatio: isVertical ? 0.12 : 0.08,
        bottomRatio: isVertical ? 0.26 : 0.18,
        rightRatio: isVertical ? 0.15 : 0.1,
        leftRatio: 0.05,
      };
  }
}

/**
 * Detects whether a caption position overlaps with occluded platform UI zones.
 */
export function isCaptionInUnsafeZone(
  position: CaptionPosition | 'center' | undefined,
  platform: SafeZonePlatform,
  aspectRatio: VideoAspectRatio
): boolean {
  if (platform === 'none' || !position) return false;
  const margins = getSafeZoneMargins(platform, aspectRatio);
  if (position === 'bottom') {
    return margins.bottomRatio >= 0.2;
  }
  return false;
}

/**
 * Returns aspect-matched container Tailwind classes so the preview canvas and
 * preview-only safe-zone overlay share the exact same aspect box without stretching.
 */
export function getPreviewContainerClasses(aspectRatio: VideoAspectRatio): string {
  switch (aspectRatio) {
    case '16:9':
      return 'w-full aspect-video max-h-full';
    case '1:1':
      return 'h-full aspect-square max-w-full';
    case '9:16':
    default:
      return 'h-full aspect-[9/16] max-w-full';
  }
}
