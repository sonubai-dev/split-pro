import { useState, useEffect } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  hasFirebaseAuthConfig,
  signInWithGoogle as fbSignInWithGoogle,
  signInWithEmail as fbSignInWithEmail,
  signUpWithEmail as fbSignUpWithEmail,
  logOut as fbLogOut,
  resetPassword as fbResetPassword,
} from '../lib/firebase';
import {
  ensureUserProfile,
  subscribeUserProfile,
  CloudUserProfile,
} from '../lib/firestoreService';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  totalExports?: number;
  theme?: 'light' | 'dark';
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(hasFirebaseAuthConfig);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasFirebaseAuthConfig) {
      setLoading(false);
      return;
    }

    let profileUnsub: (() => void) | null = null;

    const authUnsub = onAuthStateChanged(
      auth,
      (currentUser) => {
        if (profileUnsub) {
          profileUnsub();
          profileUnsub = null;
        }

        setUser(currentUser);
        setLoading(false);

        if (currentUser) {
          // Immediately expose auth profile so UI never blocks waiting for Firestore
          setUserProfile({
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || 'Creator',
            photoURL: currentUser.photoURL || '',
          });

          const savedTheme =
            typeof window !== 'undefined' &&
            localStorage.getItem('precision_split_theme') === 'dark'
              ? 'dark'
              : 'light';

          // Ensure profile exists in Firestore and subscribe to live updates
          ensureUserProfile(currentUser, savedTheme)
            .then((cloud: CloudUserProfile | null) => {
              if (cloud) {
                setCloudSynced(true);
                setUserProfile((prev) => ({
                  uid: currentUser.uid,
                  email: cloud.email || prev?.email || currentUser.email || '',
                  displayName: cloud.displayName || prev?.displayName || currentUser.displayName || 'Creator',
                  photoURL: cloud.photoURL || prev?.photoURL || currentUser.photoURL || '',
                  totalExports: cloud.totalExports ?? 0,
                  theme: cloud.theme,
                }));
              }
            })
            .catch((err) => {
              console.warn('Firestore profile bootstrap skipped:', err);
              setCloudSynced(false);
            });

          profileUnsub = subscribeUserProfile(
            currentUser.uid,
            (cloud) => {
              if (cloud) {
                setCloudSynced(true);
                setUserProfile({
                  uid: currentUser.uid,
                  email: cloud.email || currentUser.email || '',
                  displayName: cloud.displayName || currentUser.displayName || 'Creator',
                  photoURL: cloud.photoURL || currentUser.photoURL || '',
                  totalExports: cloud.totalExports ?? 0,
                  theme: cloud.theme,
                });
              }
            },
            () => {
              setCloudSynced(false);
            }
          );
        } else {
          setUserProfile(null);
          setCloudSynced(false);
        }
      },
      (err) => {
        console.error('Firebase Auth State Error:', err);
        setError(err.message);
        setLoading(false);
      }
    );

    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
    };
  }, []);

  const signInWithGoogle = async () => {
    setError(null);
    try {
      return await fbSignInWithGoogle();
    } catch (err: any) {
      setError(err?.message || 'Google Sign-In failed');
      throw err;
    }
  };

  const signInWithEmail = async (email: string, pass: string) => {
    setError(null);
    try {
      return await fbSignInWithEmail(email, pass);
    } catch (err: any) {
      setError(err?.message || 'Email Sign-In failed');
      throw err;
    }
  };

  const signUpWithEmail = async (email: string, pass: string, name?: string) => {
    setError(null);
    try {
      return await fbSignUpWithEmail(email, pass, name);
    } catch (err: any) {
      setError(err?.message || 'Sign-Up failed');
      throw err;
    }
  };

  const logOut = async () => {
    setError(null);
    try {
      await fbLogOut();
    } catch (err: any) {
      setError(err?.message || 'Sign-Out failed');
      throw err;
    }
  };

  const resetPassword = async (email: string) => {
    setError(null);
    try {
      await fbResetPassword(email);
    } catch (err: any) {
      setError(err?.message || 'Password reset failed');
      throw err;
    }
  };

  return {
    user,
    userProfile,
    loading,
    cloudSynced,
    error,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    logOut,
    resetPassword,
    clearError: () => setError(null),
  };
}
