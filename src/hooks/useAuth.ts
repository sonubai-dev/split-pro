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

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(hasFirebaseAuthConfig);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasFirebaseAuthConfig) {
      setLoading(false);
      return;
    }

    const authUnsub = onAuthStateChanged(
      auth,
      (currentUser) => {
        setUser(currentUser);
        setLoading(false);

        if (currentUser) {
          setUserProfile({
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || 'Creator',
            photoURL: currentUser.photoURL || '',
          });
        } else {
          setUserProfile(null);
        }
      },
      (err) => {
        console.error('Firebase Auth State Error:', err);
        setError(err.message);
        setLoading(false);
      }
    );

    return () => authUnsub();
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
    error,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    logOut,
    resetPassword,
    clearError: () => setError(null),
  };
}
