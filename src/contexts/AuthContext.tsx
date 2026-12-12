import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AuthMode } from '@/types';

const GUEST_STORAGE_KEY = 'qq_guest_mode_v2';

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<AuthMode>('loading');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (session?.user) {
          setUser(session.user);
          setMode('authenticated');
          localStorage.removeItem(GUEST_STORAGE_KEY);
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
        setUser(null);
        setMode('guest');
      }
    }

    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setUser(session.user);
        setMode('authenticated');
        localStorage.removeItem(GUEST_STORAGE_KEY);
        setAuthModalOpen(false);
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
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    localStorage.removeItem(GUEST_STORAGE_KEY);
    return { error: null };
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message, needsConfirmation: false };
    return { error: null, needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem(GUEST_STORAGE_KEY);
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
