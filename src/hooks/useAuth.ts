import { useState, useEffect } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  isUserSuperAdmin,
  signInWithGoogle as fbSignInWithGoogle,
  signInWithEmail as fbSignInWithEmail,
  signUpWithEmail as fbSignUpWithEmail,
  logOut as fbLogOut,
  resetPassword as fbResetPassword,
} from '../lib/firebase';

export interface UserProfile {
  uid: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
  role: 'free_user' | 'pro_creator' | 'admin' | 'super_admin' | 'user' | 'pro';
  status: 'active' | 'suspended';
  totalExports: number;
  lastLoginAt?: any;
  lastActiveAt?: any;
  createdAt?: any;
  isAdmin?: boolean;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let profileUnsub: (() => void) | null = null;

    const authUnsub = onAuthStateChanged(
      auth,
      (currentUser) => {
        setUser(currentUser);
        setLoading(false);

        if (profileUnsub) {
          profileUnsub();
          profileUnsub = null;
        }

        if (currentUser) {
          const userDocRef = doc(db, 'users', currentUser.uid);
          profileUnsub = onSnapshot(
            userDocRef,
            (snap) => {
              if (snap.exists()) {
                const data = snap.data();
                const isAdmin = isUserSuperAdmin(currentUser) || data.role === 'super_admin' || data.role === 'admin';
                setUserProfile({
                  uid: currentUser.uid,
                  email: currentUser.email || '',
                  displayName: data.displayName || currentUser.displayName || '',
                  photoURL: data.photoURL || currentUser.photoURL || '',
                  role: isAdmin ? 'super_admin' : (data.role || 'free_user'),
                  status: data.status || 'active',
                  totalExports: typeof data.totalExports === 'number' ? data.totalExports : 0,
                  lastLoginAt: data.lastLoginAt,
                  lastActiveAt: data.lastActiveAt,
                  createdAt: data.createdAt,
                  isAdmin,
                });
              } else {
                const isAdmin = isUserSuperAdmin(currentUser);
                setUserProfile({
                  uid: currentUser.uid,
                  email: currentUser.email || '',
                  displayName: currentUser.displayName || '',
                  photoURL: currentUser.photoURL || '',
                  role: isAdmin ? 'super_admin' : 'free_user',
                  status: 'active',
                  totalExports: 0,
                  isAdmin,
                });
              }
            },
            (err) => {
              console.warn('Could not listen to user profile in Firestore:', err);
            }
          );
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

    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
    };
  }, []);

  const signInWithGoogle = async () => {
    setError(null);
    try {
      const u = await fbSignInWithGoogle();
      return u;
    } catch (err: any) {
      setError(err?.message || 'Google Sign-In failed');
      throw err;
    }
  };

  const signInWithEmail = async (email: string, pass: string) => {
    setError(null);
    try {
      const u = await fbSignInWithEmail(email, pass);
      return u;
    } catch (err: any) {
      setError(err?.message || 'Email Sign-In failed');
      throw err;
    }
  };

  const signUpWithEmail = async (email: string, pass: string, name?: string) => {
    setError(null);
    try {
      const u = await fbSignUpWithEmail(email, pass, name);
      return u;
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
