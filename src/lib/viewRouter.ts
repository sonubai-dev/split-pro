export type AppView = 'home' | 'slicer' | 'video';

/**
 * Parses a URL hash fragment (e.g. `#/slicer?preset=carousel` or `#/video`) into a supported studio view.
 * Malformed or unknown routes fall back safely to `'home'`.
 */
export function parseViewFromHash(hash: string): AppView {
  if (!hash) return 'home';
  const cleaned = hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  if (cleaned === '/slicer' || cleaned === 'slicer') return 'slicer';
  if (cleaned === '/video' || cleaned === 'video') return 'video';
  return 'home';
}

/**
 * Serializes a studio view into a canonical hash route.
 */
export function viewToHash(view: AppView): string {
  switch (view) {
    case 'slicer':
      return '#/slicer';
    case 'video':
      return '#/video';
    case 'home':
    default:
      return '#/';
  }
}

/**
 * Enforces suspension status across URL hash deep links and navigation transitions.
 */
export function resolveAuthorizedView(target: AppView, isSuspended: boolean): AppView {
  if (isSuspended && target !== 'home') {
    return 'home';
  }
  return target;
}

/**
 * Extracts an optional `?preset=` parameter from a URL hash fragment.
 */
export function parsePresetFromHash(hash: string): string | null {
  if (!hash || !hash.includes('?')) return null;
  const query = hash.split('?')[1];
  if (!query) return null;
  try {
    const params = new URLSearchParams(query);
    const preset = params.get('preset');
    return preset ? preset.trim() : null;
  } catch {
    return null;
  }
}
