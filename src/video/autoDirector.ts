import {
  ColorGradeType,
  SlideMotion,
  VideoAspectRatio,
  VideoTransition,
  VisualEffectType,
  HookAnimationType,
} from './types';

export interface SlideVisualProfile {
  focalX: number; // 0..1 normalized subject center X
  focalY: number; // 0..1 normalized subject center Y
  avgLuminance: number; // 0..255
  warmth: number; // -1 (cool) .. +1 (warm)
}

export interface AutoDirectorPlan {
  slideMotions: SlideMotion[];
  transition: VideoTransition;
  transitionDuration: number;
  durationPerSlide: number;
  colorGrade: ColorGradeType;
  visualEffect: VisualEffectType;
  beatPulseIntensity: number;
  captionColor: string;
  captionPosition: 'top' | 'bottom';
  viralHook: {
    text: string;
    animation: HookAnimationType;
    position: 'top' | 'center';
  };
  summary: string;
}

/**
 * Feature 1: Lightweight client-side focal-point & color-tone analyzer.
 * Computes an edge + brightness saliency centroid from an RGBA pixel buffer
 * so camera pans/zooms focus naturally on the subject instead of cutting it off.
 */
export function analyzeSlidePixels(
  data: Uint8ClampedArray | number[],
  width: number,
  height: number
): SlideVisualProfile {
  if (!width || !height || data.length < width * height * 4) {
    return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
  }

  let lumSum = 0;
  let warmSum = 0;
  let weightSum = 0;
  let weightedX = 0;
  let weightedY = 0;

  const stride = Math.max(1, Math.floor(Math.max(width, height) / 48));
  let sampleCount = 0;

  for (let y = stride; y < height - stride; y += stride) {
    for (let x = stride; x < width - stride; x += stride) {
      const idx = (y * width + x) * 4;
      const rightIdx = (y * width + (x + stride)) * 4;
      const downIdx = ((y + stride) * width + x) * 4;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      lumSum += lum;
      warmSum += (r - b) / 255;
      sampleCount++;

      // Local edge energy approximates subject salience (faces, text, products)
      const edgeX =
        Math.abs(r - data[rightIdx]) +
        Math.abs(g - data[rightIdx + 1]) +
        Math.abs(b - data[rightIdx + 2]);
      const edgeY =
        Math.abs(r - data[downIdx]) +
        Math.abs(g - data[downIdx + 1]) +
        Math.abs(b - data[downIdx + 2]);
      const saliency = (edgeX + edgeY) / 6;

      // Mild center bias avoids jumping to noisy extreme borders
      const nx = x / width;
      const ny = y / height;
      const distCenter = Math.hypot(nx - 0.5, ny - 0.5);
      const centerWeight = Math.max(0.25, 1 - distCenter * 0.9);
      const w = saliency * centerWeight;

      if (w > 2) {
        weightedX += nx * w;
        weightedY += ny * w;
        weightSum += w;
      }
    }
  }

  const clamp01 = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const focalX = weightSum > 0 ? clamp01(weightedX / weightSum, 0.22, 0.78) : 0.5;
  const focalY = weightSum > 0 ? clamp01(weightedY / weightSum, 0.22, 0.78) : 0.5;
  const avgLuminance = sampleCount > 0 ? lumSum / sampleCount : 128;
  const warmth = sampleCount > 0 ? warmSum / sampleCount : 0;

  return {
    focalX: Number(focalX.toFixed(3)),
    focalY: Number(focalY.toFixed(3)),
    avgLuminance: Math.round(avgLuminance),
    warmth: Number(warmth.toFixed(3)),
  };
}

/**
 * Analyzes an HTMLImageElement or ImageBitmap using a tiny 64x64 offscreen canvas (< 2ms).
 */
export function analyzeSlideElement(
  source: HTMLImageElement | ImageBitmap | HTMLCanvasElement | null | undefined
): SlideVisualProfile {
  if (!source || typeof document === 'undefined') {
    return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
  }
  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
    ctx.drawImage(source as CanvasImageSource, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);
    return analyzeSlidePixels(imgData.data, size, size);
  } catch {
    return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
  }
}

/**
 * Feature 2: Cinema speed-ramp easing curve.
 * Fast whip-in transition slowing smoothly into a dramatic hold frame.
 */
export function applySpeedRamp(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.35) {
    // Punchy acceleration whip-in
    const k = c / 0.35;
    return 0.55 * (k * k * (2.2 - 1.2 * k));
  }
  // Smooth cinematic deceleration hold
  const k = (c - 0.35) / 0.65;
  return 0.55 + 0.45 * (1 - Math.pow(1 - k, 2.6));
}

/**
 * Feature 3: Auto beat-matched subtle zoom punch (1.00x -> 1.035x).
 */
export function computeBeatZoomPunch(
  timeSec: number,
  beatTimesSec: number[] | undefined,
  intensity: number = 0.65
): number {
  if (!beatTimesSec || beatTimesSec.length === 0 || intensity <= 0) return 1;
  let minDelta = Infinity;
  for (let i = 0; i < beatTimesSec.length; i++) {
    const d = timeSec - beatTimesSec[i];
    if (d >= 0 && d < 0.28 && d < minDelta) {
      minDelta = d;
    }
  }
  if (!Number.isFinite(minDelta)) return 1;
  const decay = Math.exp(-minDelta * 14);
  return Number((1 + decay * 0.035 * Math.min(1, intensity)).toFixed(4));
}

/**
 * Optional lightweight WebAudio synthesized transition whoosh micro-SFX.
 */
export function synthesizeTransitionWhoosh(durationSec: number = 0.22): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      ch[i] = (Math.random() * 2 - 1) * env * 0.14;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + durationSec);
    filter.Q.value = 1.6;

    src.connect(filter);
    filter.connect(ctx.destination);
    src.start();
    src.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Audio playback may be blocked prior to user gesture
  }
}

/**
 * Feature 4: Smart high-contrast caption color & safe-zone placement.
 */
export function buildSmartCaptionStyle(
  avgLuminance: number,
  aspectRatio: VideoAspectRatio
): { color: string; position: 'top' | 'bottom' } {
  const isBright = avgLuminance >= 145;
  return {
    color: isBright ? '#062C22' : '#FFFFFF',
    // Keep clear of Instagram/TikTok bottom description overlay in 9:16 reels
    position: aspectRatio === '9:16' ? 'top' : 'bottom',
  };
}

/**
 * Feature 5: 1-Click Auto-Director.
 * Chooses a cohesive cinematic color grade, non-repeating focal-aware camera sequence,
 * pacing, transitions, visual effect, and smart caption style automatically.
 */
export function runAutoDirector(
  profiles: SlideVisualProfile[],
  aspectRatio: VideoAspectRatio,
  existingHookText?: string
): AutoDirectorPlan {
  const count = Math.max(1, profiles.length);
  const avgLum = profiles.reduce((acc, p) => acc + p.avgLuminance, 0) / count;
  const avgWarmth = profiles.reduce((acc, p) => acc + p.warmth, 0) / count;

  // Pick cohesive color grade from actual slide lighting/warmth
  let colorGrade: ColorGradeType = 'crisp_luxury';
  let visualEffect: VisualEffectType = 'film_grain';
  if (avgLum < 105) {
    colorGrade = 'twilight';
    visualEffect = 'sunbeam_sweep';
  } else if (avgWarmth > 0.08) {
    colorGrade = 'golden_hour';
    visualEffect = 'sunbeam_sweep';
  }

  // Pick pacing based on slide count so reels hit optimal 12–18s retention window
  const durationPerSlide = count >= 6 ? 2.4 : count >= 4 ? 2.8 : 3.4;

  // Build non-repeating, focal-point-guided cinematic camera sequence
  const fallbackPool: SlideMotion[] = [
    'handheld_walk_in',
    'parallax_left',
    'orbit_right',
    'handheld_pan_right',
    'push_back',
    'parallax_right',
    'handheld_pan_left',
    'push_in',
  ];

  const slideMotions: SlideMotion[] = [];
  for (let i = 0; i < count; i++) {
    const p = profiles[i] || { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
    let pick: SlideMotion;
    if (i === 0) {
      pick = 'handheld_walk_in';
    } else if (i === count - 1) {
      pick = 'push_back';
    } else if (p.focalX < 0.42) {
      pick = 'parallax_right';
    } else if (p.focalX > 0.58) {
      pick = 'parallax_left';
    } else {
      pick = fallbackPool[i % fallbackPool.length];
    }

    // Never repeat the exact same motion on consecutive slides
    if (i > 0 && pick === slideMotions[i - 1]) {
      pick = fallbackPool[(i + 2) % fallbackPool.length];
    }
    slideMotions.push(pick);
  }

  const transition: VideoTransition = count >= 5 ? 'zoom' : 'slide';
  const captionStyle = buildSmartCaptionStyle(avgLum, aspectRatio);

  return {
    slideMotions,
    transition,
    transitionDuration: count >= 5 ? 0.4 : 0.5,
    durationPerSlide,
    colorGrade,
    visualEffect,
    beatPulseIntensity: 0.7,
    captionColor: captionStyle.color,
    captionPosition: captionStyle.position,
    viralHook: {
      text: existingHookText?.trim() || 'Wait for the final reveal',
      animation: 'glass_pill',
      position: 'top',
    },
    summary: `Auto-Director applied ${colorGrade.replace('_', ' ')} grade, ${slideMotions.length} focal-aware camera moves, and ${durationPerSlide}s smart pacing.`,
  };
}
