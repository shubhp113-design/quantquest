import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { useAuth } from '@/contexts/AuthContext';
import {
  flushSyncQueue,
  getPendingSyncCount,
  subscribeSyncQueue,
} from '@/lib/offlineSync';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface OfflineContextValue {
  isOnline: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  applyUpdate: () => Promise<void>;
  canInstall: boolean;
  isInstalled: boolean;
  promptInstall: () => Promise<void>;
  pendingSyncCount: number;
  isSyncing: boolean;
  syncNow: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    Boolean(nav.standalone)
  );
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [offlineReady, setOfflineReady] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? Boolean(navigator.serviceWorker.controller)
      : false
  );
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isInstalled, setIsInstalled] = useState<boolean>(detectStandalone);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() =>
    getPendingSyncCount(user?.id)
  );
  const [isSyncing, setIsSyncing] = useState(false);

  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  // Register PWA service worker for offline precaching & updates
  useEffect(() => {
    try {
      const updateSW = registerSW({
        immediate: true,
        onOfflineReady() {
          setOfflineReady(true);
        },
        onNeedRefresh() {
          setNeedRefresh(true);
        },
        onRegisteredSW(_url, reg) {
          if (reg?.active) {
            setOfflineReady(true);
          }
        },
      });
      updateSWRef.current = updateSW;
    } catch {
      // Ignore SW registration errors in unsupported environments
    }
  }, []);

  // Track browser online / offline status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Track PWA install prompt & installed state
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    const mqStandalone = window.matchMedia('(display-mode: standalone)');
    const mqWco = window.matchMedia('(display-mode: window-controls-overlay)');
    const mqFullscreen = window.matchMedia('(display-mode: fullscreen)');
    const onDisplayChange = () => setIsInstalled(detectStandalone());

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    mqStandalone.addEventListener?.('change', onDisplayChange);
    mqWco.addEventListener?.('change', onDisplayChange);
    mqFullscreen.addEventListener?.('change', onDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      mqStandalone.removeEventListener?.('change', onDisplayChange);
      mqWco.removeEventListener?.('change', onDisplayChange);
      mqFullscreen.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  // Keep pending sync counter reactive
  useEffect(() => {
    setPendingSyncCount(getPendingSyncCount(user?.id));
    return subscribeSyncQueue(() => {
      setPendingSyncCount(getPendingSyncCount(user?.id));
    });
  }, [user?.id]);

  const syncNow = useCallback(async () => {
    if (!user?.id || !isOnline) return;
    setIsSyncing(true);
    try {
      await flushSyncQueue(user.id);
    } finally {
      setIsSyncing(false);
      setPendingSyncCount(getPendingSyncCount(user.id));
    }
  }, [user?.id, isOnline]);

  // Automatically flush queued offline mutations when online & signed in
  useEffect(() => {
    if (isOnline && user?.id && getPendingSyncCount(user.id) > 0) {
      void syncNow();
    }
  }, [isOnline, user?.id, syncNow]);

  const promptInstall = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  const applyUpdate = useCallback(async () => {
    if (updateSWRef.current) {
      await updateSWRef.current(true);
    } else {
      window.location.reload();
    }
  }, []);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        offlineReady,
        needRefresh,
        applyUpdate,
        canInstall: Boolean(installPrompt) && !isInstalled,
        isInstalled,
        promptInstall,
        pendingSyncCount,
        isSyncing,
        syncNow,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error('useOffline must be used within an OfflineProvider');
  }
  return ctx;
}
