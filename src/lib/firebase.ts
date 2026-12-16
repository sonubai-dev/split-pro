import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  sendPasswordResetEmail,
  User,
} from 'firebase/auth';

// Client-side Firebase Authentication configuration loaded from Vite environment variables
const env: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && (import.meta as any).env ? (import.meta as any).env : {};

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  measurementId: env.VITE_FIREBASE_MESSUREMENT_ID || '',
};

export const hasFirebaseAuthConfig = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

// Initialize Firebase App singleton strictly for Authentication (no database/Firestore/storage)
export const app = hasFirebaseAuthConfig
  ? !getApps().length
    ? initializeApp(firebaseConfig)
    : getApp()
  : (null as any);

export const auth = hasFirebaseAuthConfig ? getAuth(app) : ({ currentUser: null } as any);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function assertAuthReady() {
  if (!hasFirebaseAuthConfig) {
    throw new Error('Firebase Authentication is not configured in environment variables.');
  }
}

/**
 * Sign In with Google popup
 */
export async function signInWithGoogle(): Promise<User> {
  assertAuthReady();
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/**
 * Sign Up with Email and Password
 */
export async function signUpWithEmail(email: string, pass: string, displayName?: string): Promise<User> {
  assertAuthReady();
  const result = await createUserWithEmailAndPassword(auth, email, pass);
  if (displayName && result.user) {
    await updateProfile(result.user, { displayName });
  }
  return result.user;
}

/**
 * Sign In with Email and Password
 */
export async function signInWithEmail(email: string, pass: string): Promise<User> {
  assertAuthReady();
  const result = await signInWithEmailAndPassword(auth, email, pass);
  return result.user;
}

/**
 * Send Password Reset Email
 */
export async function resetPassword(email: string): Promise<void> {
  assertAuthReady();
  return sendPasswordResetEmail(auth, email);
}

/**
 * Sign Out
 */
export async function logOut(): Promise<void> {
  if (!hasFirebaseAuthConfig) return;
  return signOut(auth);
}
