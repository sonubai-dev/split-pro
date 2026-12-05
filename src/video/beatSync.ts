/**
 * Beat-Sync Engine (100% client-side Web Audio API onset detector + deterministic timeline snapper).
 * No external API keys or servers required.
 */

export interface BeatAnalysisResult {
  bpm: number;
  beatTimesSec: number[];
  durationSec: number;
}

/**
 * Detects beat timestamps and estimated BPM from mono PCM float samples.
 * Uses windowed RMS energy + adaptive moving-average peak picking with refractory debounce.
 */
export function detectBeatsFromPcm(
  samples: Float32Array,
  sampleRate: number
): BeatAnalysisResult {
  if (!samples || samples.length === 0 || sampleRate <= 0) {
    return { bpm: 120, beatTimesSec: [], durationSec: 0 };
  }

  const durationSec = samples.length / sampleRate;
  const windowSize = Math.max(256, Math.round(sampleRate * 0.04)); // 40ms energy window
  const hopSize = Math.max(128, Math.round(windowSize / 2)); // 20ms hop
  const energies: number[] = [];

  for (let start = 0; start + windowSize <= samples.length; start += hopSize) {
    let sumSq = 0;
    for (let i = start; i < start + windowSize; i++) {
      const s = samples[i];
      sumSq += s * s;
    }
    energies.push(Math.sqrt(sumSq / windowSize));
  }

  if (energies.length === 0) {
    return { bpm: 120, beatTimesSec: [], durationSec };
  }

  const historyRadius = 15; // ~300ms each side
  const minGapSec = 0.3; // Cap at ~200 BPM max
  const beatTimesSec: number[] = [];
  let lastBeatTime = -minGapSec;

  for (let i = 1; i < energies.length - 1; i++) {
    const startIdx = Math.max(0, i - historyRadius);
    const endIdx = Math.min(energies.length - 1, i + historyRadius);
    let localSum = 0;
    for (let j = startIdx; j <= endIdx; j++) {
      localSum += energies[j];
    }
    const localAvg = localSum / (endIdx - startIdx + 1);
    const curr = energies[i];
    const isPeak = curr >= energies[i - 1] && curr > energies[i + 1];
    const threshold = Math.max(0.015, localAvg * 1.38);

    if (isPeak && curr > threshold) {
      const timeSec = (i * hopSize) / sampleRate;
      if (timeSec - lastBeatTime >= minGapSec) {
        beatTimesSec.push(Number(timeSec.toFixed(3)));
        lastBeatTime = timeSec;
      }
    }
  }

  // Estimate BPM from median inter-beat interval clamped to [70, 175]
  let bpm = 120;
  if (beatTimesSec.length >= 3) {
    const intervals: number[] = [];
    for (let i = 1; i < beatTimesSec.length; i++) {
      const delta = beatTimesSec[i] - beatTimesSec[i - 1];
      if (delta >= 0.3 && delta <= 1.2) {
        intervals.push(delta);
      }
    }
    if (intervals.length > 0) {
      intervals.sort((a, b) => a - b);
      const medianInterval = intervals[Math.floor(intervals.length / 2)];
      bpm = Math.max(70, Math.min(175, Math.round(60 / medianInterval)));
    }
  }

  return { bpm, beatTimesSec, durationSec };
}

/**
 * Decodes an uploaded audio File in the browser using Web Audio API and detects beats.
 */
export async function analyzeAudioFileBeats(file: File): Promise<BeatAnalysisResult> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      : null;

  if (!AudioCtx) {
    return { bpm: 120, beatTimesSec: [], durationSec: 0 };
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = audioBuffer.getChannelData(0);
    const result = detectBeatsFromPcm(channel, audioBuffer.sampleRate);
    return {
      ...result,
      durationSec: audioBuffer.duration,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Builds per-slide durations aligned to detected beat timestamps.
 * Ensures every slide gets a clean duration between 1.2s and 6.0s.
 */
export function buildBeatAlignedSlideDurations(
  slideCount: number,
  beatTimesSec: number[],
  fallbackDurationSec: number,
  beatsPerCut = 4
): number[] {
  if (slideCount <= 0) return [];
  const safeFallback = Math.max(1, Math.min(10, fallbackDurationSec));

  if (!beatTimesSec || beatTimesSec.length < 2) {
    return Array.from({ length: slideCount }, () => safeFallback);
  }

  const durations: number[] = [];
  let prevCutTime = 0;
  let beatCursor = 0;

  for (let s = 0; s < slideCount; s++) {
    let targetIdx = beatCursor + beatsPerCut;
    // Advance until segment is at least 1.2s so cuts feel crisp, not strobing
    while (
      targetIdx < beatTimesSec.length &&
      beatTimesSec[targetIdx] - prevCutTime < 1.2
    ) {
      targetIdx++;
    }

    if (targetIdx < beatTimesSec.length) {
      const nextCut = beatTimesSec[targetIdx];
      const seg = Math.max(1.2, Math.min(6.0, Number((nextCut - prevCutTime).toFixed(3))));
      durations.push(seg);
      prevCutTime = nextCut;
      beatCursor = targetIdx;
    } else {
      durations.push(safeFallback);
    }
  }

  return durations;
}

/**
 * Returns a [0..1] transient pulse intensity near any detected beat timestamp.
 */
export function computeBeatPulseFactor(
  timeSec: number,
  beatTimesSec: number[] | undefined,
  audioDurationSec?: number
): number {
  if (!beatTimesSec || beatTimesSec.length === 0) return 0;
  const effectiveTime =
    audioDurationSec && audioDurationSec > 0 ? timeSec % audioDurationSec : timeSec;

  // Find closest prior or matching beat within a 220ms decay envelope
  let minDist = Infinity;
  for (let i = 0; i < beatTimesSec.length; i++) {
    const diff = effectiveTime - beatTimesSec[i];
    if (diff >= 0 && diff < 0.22 && diff < minDist) {
      minDist = diff;
    }
  }
  if (!Number.isFinite(minDist)) return 0;
  return Math.max(0, 1 - minDist / 0.22);
}
