import { VideoSettings } from './types';

/**
 * Reorders an array immutably by moving `fromIndex` to `toIndex`.
 * Returns a shallow copy untouched if indices are out of bounds or equal.
 */
export function reorderArrayItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  const copy = [...items];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= copy.length ||
    toIndex >= copy.length ||
    fromIndex === toIndex
  ) {
    return copy;
  }
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Computes cumulative start timestamp (in seconds) for each active slide.
 */
export function getSlideStartTimesSec(settings: VideoSettings): number[] {
  const activeSlides = settings.slides.filter((s) => s.included);
  const starts: number[] = [];
  let accum = 0;
  for (let i = 0; i < activeSlides.length; i++) {
    starts.push(Number(accum.toFixed(3)));
    const dur =
      settings.beatSyncEnabled &&
      settings.slideDurationsSec &&
      settings.slideDurationsSec[i] > 0
        ? settings.slideDurationsSec[i]
        : settings.durationPerSlide;
    accum += Math.max(0.4, dur);
  }
  return starts;
}

/**
 * Maps audio beat onset timestamps to `0..100` timeline percentages for scrubber tick marks.
 */
export function getBeatMarkerPercentages(
  beatTimesSec: number[] | undefined,
  totalDurationSec: number
): number[] {
  if (!beatTimesSec || beatTimesSec.length === 0 || totalDurationSec <= 0) {
    return [];
  }
  const result: number[] = [];
  for (const t of beatTimesSec) {
    if (t >= 0 && t <= totalDurationSec) {
      result.push(Number(((t / totalDurationSec) * 100).toFixed(2)));
    }
  }
  return result;
}

/**
 * Guards global studio keyboard shortcuts when focus is inside an editable form field.
 */
export function isEditableKeyboardTarget(tagName: string | undefined | null): boolean {
  if (!tagName) return false;
  const upper = tagName.toUpperCase();
  return upper === 'INPUT' || upper === 'TEXTAREA' || upper === 'SELECT';
}

/**
 * Returns `blob:` URLs from `trackedUrls` that are no longer referenced anywhere in `activeUrls`.
 */
export function collectUnusedBlobUrls(
  trackedUrls: Iterable<string>,
  activeUrls: Iterable<string>
): string[] {
  const activeSet = new Set(activeUrls);
  const unused: string[] = [];
  for (const url of trackedUrls) {
    if (typeof url === 'string' && url.startsWith('blob:') && !activeSet.has(url)) {
      unused.push(url);
    }
  }
  return unused;
}
