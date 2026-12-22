import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  writeBatch,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db } from './firebase';
import type { RecentExport } from '../hooks/useRecentExports';
import type { MotionDraftSnapshot } from '../video/draftStorage';

export interface CloudUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  theme: 'light' | 'dark';
  totalExports: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface CloudEditorSettings {
  theme?: 'light' | 'dark';
  outputFormat?: 'png' | 'jpeg' | 'webp';
  resolutionMode?: string;
  namingPrefix?: string;
  updatedAt?: unknown;
}

export interface CloudMotionDraft {
  id: string;
  version: 1;
  savedAt: number;
  title?: string;
  settings: Record<string, unknown>;
  slides: Array<Record<string, unknown>>;
  updatedAt?: unknown;
}

/**
 * Sanitizes an export record for Firestore storage (strips oversized inline thumbnails
 * so documents stay compact and well under Firestore's 1 MiB limit).
 */
export function sanitizeExportForFirestore(entry: RecentExport) {
  return {
    id: String(entry.id || '').slice(0, 128),
    filename: String(entry.filename || 'export.zip').slice(0, 240) || 'export.zip',
    timestamp: Number.isFinite(entry.timestamp) && entry.timestamp >= 0 ? entry.timestamp : Date.now(),
    count: Math.max(0, Math.min(500, Math.round(Number(entry.count) || 0))),
    ...(typeof entry.rows === 'number' ? { rows: Math.max(0, Math.min(100, Math.round(entry.rows))) } : {}),
    ...(typeof entry.columns === 'number' ? { columns: Math.max(0, Math.min(100, Math.round(entry.columns))) } : {}),
    ...(typeof entry.mode === 'string' ? { mode: entry.mode.slice(0, 40) } : {}),
    ...(typeof entry.resolution === 'string' ? { resolution: entry.resolution.slice(0, 60) } : {}),
    ...(Array.isArray(entry.slices)
      ? {
          slices: entry.slices.slice(0, 100).map((s) => ({
            index: Number(s.index) || 0,
            ...(s.name ? { name: String(s.name).slice(0, 180) } : {}),
            ...(typeof s.width === 'number' ? { width: s.width } : {}),
            ...(typeof s.height === 'number' ? { height: s.height } : {}),
          })),
        }
      : {}),
  };
}

/**
 * Strips binary Blobs and undefined values so a MotionDraftSnapshot is safe for Firestore.
 */
export function sanitizeDraftForFirestore(
  draft: MotionDraftSnapshot,
  draftId = 'latest_motion_draft',
  title = 'Latest Motion Reel'
): Omit<CloudMotionDraft, 'updatedAt'> {
  const cleanSettings = JSON.parse(JSON.stringify(draft.settings || {}));
  const cleanSlides = (Array.isArray(draft.slides) ? draft.slides : [])
    .slice(0, 100)
    .map(({ blob: _blob, ...rest }) => JSON.parse(JSON.stringify(rest)));

  return {
    id: draftId.slice(0, 128),
    version: 1,
    savedAt: Number.isFinite(draft.savedAt) && draft.savedAt >= 0 ? draft.savedAt : Date.now(),
    title: String(title).slice(0, 160),
    settings: cleanSettings,
    slides: cleanSlides,
  };
}

/**
 * Ensures the signed-in user has a Firestore profile document and updates lastLoginAt.
 */
export async function ensureUserProfile(
  user: User,
  theme: 'light' | 'dark' = 'light'
): Promise<CloudUserProfile | null> {
  if (!db || !user?.uid) return null;

  const userRef = doc(db, 'users', user.uid);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    const newProfile: CloudUserProfile = {
      uid: user.uid,
      email: (user.email || '').slice(0, 320),
      displayName: (user.displayName || 'Creator').slice(0, 120),
      photoURL: (user.photoURL || '').slice(0, 1024),
      theme,
      totalExports: 0,
    };
    await setDoc(userRef, {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    });
    return newProfile;
  }

  await updateDoc(userRef, {
    email: (user.email || '').slice(0, 320),
    displayName: (user.displayName || snap.data().displayName || 'Creator').slice(0, 120),
    photoURL: (user.photoURL || snap.data().photoURL || '').slice(0, 1024),
    updatedAt: serverTimestamp(),
    lastLoginAt: serverTimestamp(),
  });

  return snap.data() as CloudUserProfile;
}

/**
 * Subscribes to the signed-in user's profile document in real time.
 */
export function subscribeUserProfile(
  uid: string,
  onData: (profile: CloudUserProfile | null) => void,
  onError?: (err: Error) => void
): Unsubscribe | null {
  if (!db || !uid) return null;
  const userRef = doc(db, 'users', uid);
  return onSnapshot(
    userRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as CloudUserProfile) : null);
    },
    (err) => {
      onError?.(err);
    }
  );
}

/**
 * Saves an export record to Firestore and atomically increments the user's totalExports counter.
 */
export async function syncExportToCloud(uid: string, entry: RecentExport): Promise<boolean> {
  if (!db || !uid || !entry?.id) return false;
  try {
    const clean = sanitizeExportForFirestore(entry);
    const batch = writeBatch(db);
    const exportRef = doc(db, 'users', uid, 'exports', clean.id);
    batch.set(exportRef, {
      ...clean,
      createdAt: serverTimestamp(),
    });
    const userRef = doc(db, 'users', uid);
    batch.update(userRef, {
      totalExports: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.warn('Firestore export sync skipped:', err);
    return false;
  }
}

/**
 * Loads the most recent cloud exports for the signed-in user.
 */
export async function fetchCloudExports(uid: string, maxItems = 15): Promise<RecentExport[]> {
  if (!db || !uid) return [];
  try {
    const exportsRef = collection(db, 'users', uid, 'exports');
    const q = query(exportsRef, orderBy('timestamp', 'desc'), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id || d.id,
        filename: data.filename || 'export.zip',
        timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
        count: typeof data.count === 'number' ? data.count : 0,
        rows: data.rows,
        columns: data.columns,
        mode: data.mode,
        resolution: data.resolution,
        slices: Array.isArray(data.slices) ? data.slices : undefined,
      };
    });
  } catch (err) {
    console.warn('Firestore fetchCloudExports skipped:', err);
    return [];
  }
}

/**
 * Deletes all cloud exports for the signed-in user.
 */
export async function clearCloudExports(uid: string): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    const exportsRef = collection(db, 'users', uid, 'exports');
    const snap = await getDocs(exportsRef);
    if (snap.empty) return true;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (err) {
    console.warn('Firestore clearCloudExports skipped:', err);
    return false;
  }
}

/**
 * Saves editor preferences (theme, default format, resolution preset, naming prefix).
 */
export async function syncEditorSettingsToCloud(
  uid: string,
  settings: Omit<CloudEditorSettings, 'updatedAt'>
): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (settings.theme === 'light' || settings.theme === 'dark') {
      payload.theme = settings.theme;
    }
    if (settings.outputFormat === 'png' || settings.outputFormat === 'jpeg' || settings.outputFormat === 'webp') {
      payload.outputFormat = settings.outputFormat;
    }
    if (typeof settings.resolutionMode === 'string') {
      payload.resolutionMode = settings.resolutionMode.slice(0, 20);
    }
    if (typeof settings.namingPrefix === 'string') {
      payload.namingPrefix = settings.namingPrefix.slice(0, 120);
    }

    const settingsRef = doc(db, 'users', uid, 'settings', 'editor');
    await setDoc(settingsRef, payload, { merge: true });
    return true;
  } catch (err) {
    console.warn('Firestore settings sync skipped:', err);
    return false;
  }
}

/**
 * Loads cloud-synced editor preferences for the signed-in user.
 */
export async function fetchCloudEditorSettings(uid: string): Promise<CloudEditorSettings | null> {
  if (!db || !uid) return null;
  try {
    const settingsRef = doc(db, 'users', uid, 'settings', 'editor');
    const snap = await getDoc(settingsRef);
    return snap.exists() ? (snap.data() as CloudEditorSettings) : null;
  } catch (err) {
    console.warn('Firestore fetchCloudEditorSettings skipped:', err);
    return null;
  }
}

/**
 * Saves Motion Video Studio draft metadata to Firestore.
 */
export async function syncMotionDraftToCloud(
  uid: string,
  draft: MotionDraftSnapshot,
  draftId = 'latest_motion_draft',
  title = 'Latest Motion Reel'
): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    const clean = sanitizeDraftForFirestore(draft, draftId, title);
    const draftRef = doc(db, 'users', uid, 'drafts', clean.id);
    await setDoc(draftRef, {
      ...clean,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    console.warn('Firestore draft sync skipped:', err);
    return false;
  }
}

/**
 * Deletes a cloud Motion Video Studio draft.
 */
export async function deleteCloudMotionDraft(uid: string, draftId = 'latest_motion_draft'): Promise<boolean> {
  if (!db || !uid) return false;
  try {
    await deleteDoc(doc(db, 'users', uid, 'drafts', draftId));
    return true;
  } catch (err) {
    console.warn('Firestore deleteCloudMotionDraft skipped:', err);
    return false;
  }
}

export interface UserApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  active: boolean;
  scopes: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

/**
 * Generates a cryptographically random `vst_live_...` token in the browser or Node.
 */
export function generateApiKeyToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `vst_live_${hex}`;
}

/**
 * Computes lowercase SHA-256 hex digest of a raw API key token using Web Crypto.
 */
export async function hashApiKeyToken(rawToken: string): Promise<string> {
  const data = new TextEncoder().encode(rawToken.trim());
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Creates a new hashed API key in Firestore (`users/{uid}/apiKeys/{keyId}`) and returns the
 * raw token ONCE for the user to copy into Claude / Codex / Antigravity / OpenCode.
 */
export async function createUserApiKey(
  uid: string,
  name: string,
  scopes: string[] = ['slicer:read', 'drafts:write', 'exports:read']
): Promise<{ rawToken: string; record: UserApiKeyRecord }> {
  const rawToken = generateApiKeyToken();
  const keyHash = await hashApiKeyToken(rawToken);
  const keyId = `key_${keyHash.slice(0, 16)}`;
  const cleanName = (name.trim() || 'Automation Key').slice(0, 80);
  const record: UserApiKeyRecord = {
    id: keyId,
    name: cleanName,
    prefix: `${rawToken.slice(0, 15)}...`,
    keyHash,
    active: true,
    scopes: scopes.slice(0, 10),
  };

  if (db && uid) {
    await setDoc(doc(db, 'users', uid, 'apiKeys', keyId), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  return { rawToken, record };
}

/**
 * Lists the signed-in user's API key metadata (never exposes raw tokens).
 */
export async function listUserApiKeys(uid: string): Promise<UserApiKeyRecord[]> {
  if (!db || !uid) return [];
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'apiKeys'));
    return snap.docs.map((d) => d.data() as UserApiKeyRecord);
  } catch (err) {
    console.warn('Firestore listUserApiKeys skipped:', err);
    return [];
  }
}

/**
 * Revokes/deletes an API key from Firestore.
 */
export async function revokeUserApiKey(uid: string, keyId: string): Promise<boolean> {
  if (!db || !uid || !keyId) return false;
  try {
    await deleteDoc(doc(db, 'users', uid, 'apiKeys', keyId));
    return true;
  } catch (err) {
    console.warn('Firestore revokeUserApiKey skipped:', err);
    return false;
  }
}
