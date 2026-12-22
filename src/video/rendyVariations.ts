import { ReelVariationPreset, SlideMotion } from './types';

export const VIRAL_HOOK_TEMPLATES: string[] = [
  'Wait until you see the inside...',
  'Step inside this space ✨',
  'Would you live here?',
  '3 details you almost missed →',
  'Watch till the end for the reveal',
];

/**
 * Generates 6 distinct Rendy-style Reel Variations from a single photo batch.
 * 100% deterministic client-side preset orchestration (no API keys required).
 */
export function generateRendyVariations(
  slideCount: number,
  beatTimesSec: number[] = [],
  bpm?: number
): ReelVariationPreset[] {
  const safeCount = Math.max(1, slideCount);
  const hasBeats = beatTimesSec.length >= 2;
  const pickPattern = (pattern: SlideMotion[]): SlideMotion[] =>
    Array.from({ length: safeCount }, (_, idx) => pattern[idx % pattern.length]);

  return [
    {
      id: 'var-luxury-push',
      name: '01 · Luxury Slow Push',
      badge: 'Clean',
      description: 'Slow architectural push-in & glide with crisp editorial grading.',
      durationPerSlide: 3.2,
      transition: 'fade',
      easing: 'ease-in-out',
      colorGrade: 'crisp_luxury',
      visualEffect: 'none',
      slideMotions: pickPattern(['push_in', 'slide_right', 'push_in', 'slide_left']),
      useBeatSync: false,
      beatPulseIntensity: 0,
    },
    {
      id: 'var-beat-sync',
      name: '02 · Beat-Sync Dynamic',
      badge: hasBeats && bpm ? `${bpm} BPM` : 'Fast Cuts',
      description: hasBeats
        ? `Cuts snapped automatically to your ${bpm ?? 120} BPM audio track with beat pulse.`
        : 'Snappy high-retention 1.8s cuts with alternating parallax & zoom.',
      durationPerSlide: 1.8,
      transition: 'zoom',
      easing: 'ease-in-out',
      colorGrade: 'crisp_luxury',
      visualEffect: 'none',
      slideMotions: pickPattern(['parallax_left', 'push_in', 'parallax_right', 'zoom_in']),
      useBeatSync: hasBeats,
      beatPulseIntensity: hasBeats ? 0.65 : 0.35,
    },
    {
      id: 'var-parallax-showcase',
      name: '03 · 2.5D Parallax Tour',
      badge: 'Camera Control',
      description: 'Multi-plane parallax sweep simulating smooth gimbal & slider depth.',
      durationPerSlide: 2.8,
      transition: 'slide',
      easing: 'ease-in-out',
      colorGrade: 'none',
      visualEffect: 'none',
      slideMotions: pickPattern(['parallax_left', 'parallax_right', 'slide_left', 'slide_right']),
      useBeatSync: false,
      beatPulseIntensity: 0,
    },
    {
      id: 'var-twilight-hearth',
      name: '04 · Twilight & Warm Glow',
      badge: 'FX Look',
      description: 'Dusk twilight color grade paired with animated warm hearth embers.',
      durationPerSlide: 3.0,
      transition: 'fade',
      easing: 'ease-in-out',
      colorGrade: 'twilight',
      visualEffect: 'fire_embers',
      slideMotions: pickPattern(['push_in', 'parallax_right', 'zoom_out']),
      useBeatSync: false,
      beatPulseIntensity: 0,
    },
    {
      id: 'var-viral-hook',
      name: '05 · Viral Hook Teaser',
      badge: 'High Retention',
      description: 'Opening kinetic text hook + golden sunbeam sweep for Reels & TikTok.',
      durationPerSlide: 2.2,
      transition: 'wipe',
      easing: 'ease-in-out',
      colorGrade: 'golden_hour',
      visualEffect: 'sunbeam_sweep',
      slideMotions: pickPattern(['push_in', 'slide_left', 'parallax_right']),
      viralHookText: VIRAL_HOOK_TEMPLATES[0],
      hookAnimation: 'pop',
      useBeatSync: hasBeats,
      beatPulseIntensity: hasBeats ? 0.4 : 0,
    },
    {
      id: 'var-waterfront-shimmer',
      name: '06 · Waterfront Shimmer',
      badge: 'Water FX',
      description: 'Animated caustic water shimmer + golden hour glow & smooth lateral slides.',
      durationPerSlide: 2.6,
      transition: 'fade',
      easing: 'ease-in-out',
      colorGrade: 'golden_hour',
      visualEffect: 'water_shimmer',
      slideMotions: pickPattern(['slide_right', 'parallax_left', 'push_in']),
      useBeatSync: false,
      beatPulseIntensity: 0,
    },
  ];
}
