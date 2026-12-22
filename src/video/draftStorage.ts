import {
  CaptionPosition,
  CaptionSize,
  SlideMotion,
  VideoSettings,
  VisualEffectType,
} from './types';

export interface DraftSlideRecord {
  id: string;
  name: string;
  width: number;
  height: number;
  motion: SlideMotion;
  visualEffect?: VisualEffectType;
  captionText?: string;
  captionPos?: CaptionPosition;
  captionSize?: CaptionSize;
  captionColor?: string;
  included: boolean;
  blob?: Blob;
}

export interface MotionDraftSnapshot {
  version: 1;
  savedAt: number;
  settings: Omit<VideoSettings, 'audio' | 'slides'> & { audioName?: string };
  slides: DraftSlideRecord[];
}

const DB_NAME = 'vistaro_motion_drafts';
const STORE_NAME = 'drafts';
const DRAFT_KEY = 'latest_motion_draft';
const LS_FALLBACK_KEY = 'vistaro_motion_draft_meta_v1';

/**
 * Serializes draft metadata safely (excluding raw binary Blobs for JSON transport).
 */
export function serializeDraftSnapshot(draft: MotionDraftSnapshot): string {
  const serializable: MotionDraftSnapshot = {
    ...draft,
    slides: draft.slides.map(({ blob: _blob, ...rest }) => rest),
  };
  return JSON.stringify(serializable);
}

/**
 * Parses and validates a JSON-serialized draft snapshot; returns `null` if invalid or corrupt.
 */
export function parseDraftSnapshot(json: string): MotionDraftSnapshot | null {
  if (!json || typeof json !== 'string') return null;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null;
    if (!parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) return null;
    if (!Array.isArray(parsed.slides)) return null;
    return parsed as MotionDraftSnapshot;
  } catch {
    return null;
  }
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeDraftToIdb(draft: MotionDraftSnapshot): Promise<boolean> {
  try {
    const db = await openDraftDb();
    if (!db) return false;
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(draft, DRAFT_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    db.close();
    return ok;
  } catch {
    return false;
  }
}

export async function saveDraftWithFallback(
  draft: MotionDraftSnapshot,
  idbWriter: (d: MotionDraftSnapshot) => Promise<boolean>,
  localWriter: (json: string) => void
): Promise<'idb' | 'localStorage' | 'none'> {
  try {
    const idbOk = await idbWriter(draft);
    if (idbOk) return 'idb';
  } catch {
    // Fall through to localWriter
  }

  try {
    localWriter(serializeDraftSnapshot(draft));
    return 'localStorage';
  } catch {
    return 'none';
  }
}

export async function saveMotionDraft(draft: MotionDraftSnapshot): Promise<void> {
  await saveDraftWithFallback(
    draft,
    writeDraftToIdb,
    (json) => {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LS_FALLBACK_KEY, json);
      }
    }
  );
}

export async function loadMotionDraft(): Promise<MotionDraftSnapshot | null> {
  try {
    const db = await openDraftDb();
    if (db) {
      const result = await new Promise<MotionDraftSnapshot | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
          req.onsuccess = () => {
            const val = req.result;
            const valid =
              val &&
              typeof val === 'object' &&
              val.version === 1 &&
              val.settings &&
              typeof val.settings === 'object' &&
              Array.isArray(val.slides);
            resolve(
              valid
                ? {
                    ...val,
                    slides: val.slides.filter((s: unknown) => Boolean(s && typeof s === 'object')),
                  }
                : null
            );
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      db.close();
      if (result) return result;
    }
  } catch {
    // Fallback below
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      return raw ? parseDraftSnapshot(raw) : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function clearMotionDraft(): Promise<void> {
  try {
    const db = await openDraftDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    }
  } catch {
    // Ignore
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LS_FALLBACK_KEY);
    }
  } catch {
    // Ignore
  }
}
