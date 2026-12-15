import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AuthMode } from '@/types';

const GUEST_STORAGE_KEY = 'qq_guest_mode_v2';
const CACHED_USER_KEY = 'qq_cached_user_v1';

interface CachedUserSnapshot {
  id: string;
  email?: string;
}

interface AuthContextValue {
  user: User | null;
  mode: AuthMode;
  isGuest: boolean;
  isAuthenticated: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  enterGuestMode: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUserSnapshot;
    if (!parsed?.id) return null;
    return {
      id: parsed.id,
      email: parsed.email,
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '',
    } as User;
  } catch {
    return null;
  }
}

function writeCachedUser(user: User | null): void {
  try {
    if (!user) {
      localStorage.removeItem(CACHED_USER_KEY);
    } else {
      const snap: CachedUserSnapshot = { id: user.id, email: user.email };
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(snap));
    }
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<AuthMode>('loading');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        // Guard against getSession hanging during offline token refresh
        const sessionResult = await Promise.race([
          supabase.auth.getSession(),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
        ]);

        if (!mounted) return;

        const session = sessionResult?.data?.session ?? null;

        if (session?.user) {
          setUser(session.user);
          writeCachedUser(session.user);
          setMode('authenticated');
          localStorage.removeItem(GUEST_STORAGE_KEY);
        } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
          // Offline-first startup: restore cached user identity or enter local mode directly
          const cached = readCachedUser();
          if (cached) {
            setUser(cached);
            setMode('authenticated');
          } else {
            localStorage.setItem(GUEST_STORAGE_KEY, 'true');
            setUser(null);
            setMode('guest');
          }
        } else if (localStorage.getItem(GUEST_STORAGE_KEY) === 'true') {
          setUser(null);
          setMode('guest');
        } else {
          setUser(null);
          setMode('unauthenticated');
        }
      } catch (err) {
        console.error('Auth initialization error:', err);
        if (!mounted) return;
        const cached = readCachedUser();
        if (cached && typeof navigator !== 'undefined' && !navigator.onLine) {
          setUser(cached);
          setMode('authenticated');
        } else {
          setUser(null);
          setMode('guest');
        }
      }
    }

    void init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setUser(session.user);
        writeCachedUser(session.user);
        setMode('authenticated');
        localStorage.removeItem(GUEST_STORAGE_KEY);
        setAuthModalOpen(false);
      } else if (event === 'SIGNED_OUT') {
        writeCachedUser(null);
        setUser(null);
        const guest = localStorage.getItem(GUEST_STORAGE_KEY) === 'true';
        setMode(guest ? 'guest' : 'unauthenticated');
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = readCachedUser();
        if (cached) {
          setUser(cached);
          setMode('authenticated');
        } else {
          setUser(null);
          setMode('guest');
        }
      } else {
        setUser(null);
        const guest = localStorage.getItem(GUEST_STORAGE_KEY) === 'true';
        setMode(guest ? 'guest' : 'unauthenticated');
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { error: 'You are currently offline. Continue in Local Mode or sign in once connected.' };
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    localStorage.removeItem(GUEST_STORAGE_KEY);
    return { error: null };
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        error: 'Account creation requires an internet connection. You can practice offline in Local Mode now.',
        needsConfirmation: false,
      };
    }
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message, needsConfirmation: false };
    return { error: null, needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem(GUEST_STORAGE_KEY);
    writeCachedUser(null);
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.error('Sign out error:', err);
    }
    setUser(null);
    setMode('unauthenticated');
  }, []);

  const enterGuestMode = useCallback(() => {
    localStorage.setItem(GUEST_STORAGE_KEY, 'true');
    setUser(null);
    setMode('guest');
    setAuthModalOpen(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        mode,
        isGuest: mode === 'guest',
        isAuthenticated: mode === 'authenticated',
        authModalOpen,
        setAuthModalOpen,
        signIn,
        signUp,
        signOut,
        enterGuestMode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
