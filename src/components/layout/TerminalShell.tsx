import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  Building2,
  Calculator,
  Binary,
  Zap,
  CandlestickChart,
  LogOut,
  LogIn,
  X,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  RefreshCw,
  Search,
  CheckCircle2,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  Sparkles,
  Layers,
  MoreHorizontal,
  Check,
  Palette,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useOffline } from '@/contexts/OfflineContext';
import { useTheme } from '@/contexts/ThemeContext';
import { AuthModal } from '@/components/auth/AuthModal';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { cn } from '@/lib/cn';

interface NavItem {
  to: string;
  label: string;
  mobileLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/questions', label: 'Question Bank', mobileLabel: 'Bank', icon: BookOpen },
  { to: '/math-lab', label: 'Execution Math', mobileLabel: 'Math', icon: Calculator },
  { to: '/tracks', label: 'Company Tracks', icon: Building2 },
  { to: '/sequence-lab', label: 'Pattern Lab', icon: Binary },
  { to: '/zap-n', label: 'Zap-N Suite', icon: Zap },
  { to: '/market', label: 'Market Making', icon: CandlestickChart },
];

const SECONDARY_MOBILE_ROUTES = NAV_ITEMS.slice(3);

const SIDEBAR_STORAGE_KEY = 'qq_sidebar_collapsed';

function readSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getRouteTitle(pathname: string): string {
  if (pathname === '/') return 'Overview';
  if (pathname.startsWith('/questions')) return 'Question Bank';
  if (pathname.startsWith('/tracks')) return 'Company Tracks';
  if (pathname.startsWith('/math-lab')) return 'Execution Math';
  if (pathname.startsWith('/sequence-lab')) return 'Pattern Lab';
  if (pathname.startsWith('/zap-n')) return 'Zap-N Suite';
  if (pathname.startsWith('/market')) return 'Market Making';
  return 'QuantQuest';
}

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const { user, mode, authModalOpen, setAuthModalOpen, signOut } = useAuth();
  const {
    isOnline,
    offlineReady,
    needRefresh,
    applyUpdate,
    canInstall,
    isInstalled,
    promptInstall,
    pendingSyncCount,
    isSyncing,
    syncNow,
  } = useOffline();
  const {
    theme,
    appearance,
    surfaceStyle,
    isDark,
    isGlass,
    themes,
    setTheme,
    setAppearance,
    setSurfaceStyle,
    toggleAppearance,
    toggleSurfaceStyle,
  } = useTheme();

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [moreOpen, setMoreOpen] = useState(false);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);

  const location = useLocation();
  const themePopoverRef = useRef<HTMLDivElement>(null);

  const isSecondaryRouteActive = SECONDARY_MOBILE_ROUTES.some((item) =>
    location.pathname.startsWith(item.to)
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // Ignore storage write errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    setMoreOpen(false);
    setThemePopoverOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (moreOpen) setMoreOpen(false);
        if (themePopoverOpen) setThemePopoverOpen(false);
        if (installHelpOpen) setInstallHelpOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen, themePopoverOpen, installHelpOpen]);

  useEffect(() => {
    if (!themePopoverOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (themePopoverRef.current && !themePopoverRef.current.contains(e.target as Node)) {
        setThemePopoverOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [themePopoverOpen]);

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-3.5">
        <div className="w-9 h-9 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)] animate-spin" />
        <p className="text-xs font-medium text-[var(--text-muted)]">
          Preparing QuantQuest...
        </p>
      </div>
    );
  }

  const syncSummary = !isOnline
    ? pendingSyncCount > 0
      ? `Offline · ${pendingSyncCount} queued`
      : 'Offline'
    : isSyncing
      ? 'Syncing...'
      : pendingSyncCount > 0
        ? `Sync queued (${pendingSyncCount})`
        : 'Online';

  const statusDotClass = !isOnline || pendingSyncCount > 0
    ? 'bg-[var(--tone-amber)]'
    : isSyncing
      ? 'bg-[var(--accent)] animate-pulse'
      : 'bg-[var(--tone-emerald)]';

  return (
    <div className="relative min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col lg:flex-row">
      {/* Subtle ambient mesh for Liquid Glass themes */}
      <div
        aria-hidden="true"
        className="glass-ambient-mesh pointer-events-none fixed inset-0 z-0"
      />

      {/* Desktop Collapsible Sidebar (lg+) */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 sticky top-0 h-screen z-20 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-[width] duration-200 ease-out',
          isGlass && 'backdrop-blur-2xl backdrop-saturate-150',
          sidebarCollapsed ? 'w-[64px]' : 'w-[240px]'
        )}
      >
        {/* Sidebar Header & Brand */}
        <div
          className={cn(
            'pwa-drag-region pwa-titlebar-pad-left shrink-0 border-b border-[var(--border-subtle)]',
            sidebarCollapsed
              ? 'py-3 px-2 flex flex-col items-center gap-2'
              : 'h-14 px-3.5 flex items-center justify-between gap-2'
          )}
        >
          <NavLink
            to="/"
            className="pwa-no-drag flex items-center gap-2.5 min-w-0 group"
            title="QuantQuest Overview"
          >
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] font-editorial text-base font-semibold shrink-0 transition-transform group-hover:scale-[1.03]">
              Q
            </div>
            {!sidebarCollapsed && (
              <span className="font-editorial text-[19px] font-medium tracking-tight text-[var(--text-primary)] truncate">
                QuantQuest
              </span>
            )}
          </NavLink>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="pwa-no-drag w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Quick Jump Trigger inside Sidebar */}
        <div className={cn('px-2.5 pt-3 pb-1 shrink-0', sidebarCollapsed && 'flex justify-center')}>
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="w-10 h-10 rounded-xl glass-input flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              aria-label="Quick Jump (⌘K)"
              title="Quick Jump (⌘K)"
            >
              <Search className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="w-full flex items-center justify-between rounded-xl glass-input px-3 py-2 min-h-[38px] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5" />
                <span>Quick Jump</span>
              </span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          aria-label="Primary navigation"
          className={cn(
            'flex-1 overflow-y-auto py-3 space-y-1',
            sidebarCollapsed ? 'px-2 flex flex-col items-center' : 'px-2.5'
          )}
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex items-center rounded-xl text-[13px] transition-all border',
                    sidebarCollapsed
                      ? 'w-10 h-10 justify-center'
                      : 'w-full gap-3 px-3 py-2.5 min-h-[40px]',
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border-[var(--accent-border)] font-medium shadow-xs'
                      : 'text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={cn(
                        'w-4 h-4 shrink-0 transition-colors',
                        isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                      )}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Sidebar Footer: Theme Switcher, Offline Sync, Install, Account */}
        <div
          className={cn(
            'p-2.5 border-t border-[var(--border-subtle)] space-y-2 shrink-0',
            sidebarCollapsed && 'flex flex-col items-center'
          )}
        >
          {/* Compact 4-Theme Selector */}
          {sidebarCollapsed ? (
            <div className="flex flex-col gap-1.5 w-full items-center">
              <button
                type="button"
                onClick={toggleSurfaceStyle}
                className="w-10 h-9 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                title={`Surface: ${isGlass ? 'Liquid Glass' : 'Claude'} (click to switch)`}
                aria-label="Toggle Liquid Glass or Claude theme"
              >
                {isGlass ? <Sparkles className="w-4 h-4 text-[var(--accent)]" /> : <Layers className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={toggleAppearance}
                className="w-10 h-9 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                title={`Mode: ${isDark ? 'Dark' : 'Light'} (click to switch)`}
                aria-label="Toggle dark or light appearance"
              >
                {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[var(--tone-amber)]" />}
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-1.5 space-y-1">
              <div className="grid grid-cols-2 gap-1" role="group" aria-label="Surface style">
                <button
                  type="button"
                  onClick={() => setSurfaceStyle('glass')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition-all cursor-pointer',
                    surfaceStyle === 'glass'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  <Sparkles className="w-3 h-3 text-[var(--accent)]" />
                  <span>Glass</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSurfaceStyle('claude')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition-all cursor-pointer',
                    surfaceStyle === 'claude'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  <Layers className="w-3 h-3" />
                  <span>Claude</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1" role="group" aria-label="Color appearance">
                <button
                  type="button"
                  onClick={() => setAppearance('dark')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition-all cursor-pointer',
                    appearance === 'dark'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  <Moon className="w-3 h-3" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAppearance('light')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition-all cursor-pointer',
                    appearance === 'light'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  <Sun className="w-3 h-3 text-[var(--tone-amber)]" />
                  <span>Light</span>
                </button>
              </div>
            </div>
          )}

          {/* Offline / Sync Status */}
          {sidebarCollapsed ? (
            <div
              className="w-10 h-9 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center"
              title={`${syncSummary}${user?.email ? ` · ${user.email}` : ' · Local mode'}`}
            >
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
              ) : !isOnline ? (
                <CloudOff className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
              ) : user ? (
                <Cloud className="w-3.5 h-3.5 text-[var(--tone-emerald)]" />
              ) : (
                <HardDrive className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className={cn('w-2 h-2 rounded-full shrink-0', statusDotClass)} />
                  <span>{syncSummary}</span>
                </span>
                {offlineReady && (
                  <span className="text-[10px] text-[var(--text-muted)]">Cached</span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] truncate">
                {!isOnline ? (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-[var(--tone-amber)] shrink-0" />
                    <span className="truncate">{user?.email || 'Local mode'}</span>
                  </>
                ) : user ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-[var(--tone-emerald)] shrink-0" />
                    <span className="truncate">{user.email}</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span className="truncate">Local mode</span>
                  </>
                )}
              </div>
              {pendingSyncCount > 0 && isOnline && user && (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  disabled={isSyncing}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-border)] border border-[var(--accent-border)] px-2 py-1.5 text-[11px] font-medium text-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={cn('w-3 h-3', isSyncing && 'animate-spin')} />
                  Sync {pendingSyncCount} pending
                </button>
              )}
            </div>
          )}

          {/* Update Offline App */}
          {needRefresh && (
            <button
              type="button"
              onClick={() => void applyUpdate()}
              title={sidebarCollapsed ? 'Update app' : undefined}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] text-xs font-medium text-[var(--tone-emerald)] transition-colors cursor-pointer hover:opacity-90',
                sidebarCollapsed ? 'w-10 h-10' : 'w-full px-3 py-2 min-h-[38px]'
              )}
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Update app</span>}
            </button>
          )}

          {/* Install App */}
          {!isInstalled && (
            canInstall ? (
              <button
                type="button"
                onClick={() => void promptInstall()}
                title={sidebarCollapsed ? 'Install app' : undefined}
                className={cn(
                  'flex items-center justify-center gap-2 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] text-xs font-medium text-[var(--tone-emerald)] transition-colors cursor-pointer hover:opacity-90',
                  sidebarCollapsed ? 'w-10 h-10' : 'w-full px-3 py-2 min-h-[38px]'
                )}
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                {!sidebarCollapsed && <span>Install App</span>}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setInstallHelpOpen(true)}
                title={sidebarCollapsed ? 'Offline install guide' : undefined}
                className={cn(
                  'flex items-center justify-center gap-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer',
                  sidebarCollapsed ? 'w-10 h-10' : 'w-full px-3 py-2 min-h-[38px]'
                )}
              >
                <Download className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                {!sidebarCollapsed && <span>Install App</span>}
              </button>
            )
          )}

          {/* Account Footer */}
          {user ? (
            <button
              type="button"
              onClick={signOut}
              title={sidebarCollapsed ? 'Sign out' : undefined}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer',
                sidebarCollapsed ? 'w-10 h-10' : 'w-full px-3 py-2 min-h-[40px]'
              )}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              title={sidebarCollapsed ? 'Sign in' : undefined}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-soft)] hover:bg-[var(--accent-border)] border border-[var(--accent-border)] text-xs font-medium text-[var(--accent)] transition-colors cursor-pointer',
                sidebarCollapsed ? 'w-10 h-10' : 'w-full px-3 py-2 min-h-[40px]'
              )}
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Sign In</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Compact Mobile Translucent Top Bar (< lg) */}
        <header
          className={cn(
            'sticky top-0 z-30 lg:hidden border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] backdrop-blur-2xl backdrop-saturate-150 px-4'
          )}
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="min-h-[52px] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] font-editorial text-sm font-semibold shrink-0">
                Q
              </div>
              <span className="font-editorial text-lg font-medium tracking-tight text-[var(--text-primary)] truncate">
                {getRouteTitle(location.pathname)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Offline Status Dot */}
              <div
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                title={syncSummary}
              >
                <span className={cn('w-2 h-2 rounded-full', statusDotClass)} />
                <span>{!isOnline ? 'Offline' : pendingSyncCount > 0 ? `${pendingSyncCount}` : 'Online'}</span>
              </div>

              {/* Quick Theme Switcher */}
              <div className="relative" ref={themePopoverRef}>
                <button
                  type="button"
                  onClick={() => setThemePopoverOpen((v) => !v)}
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                  aria-label="Switch theme"
                  aria-expanded={themePopoverOpen}
                >
                  {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[var(--tone-amber)]" />}
                </button>

                {themePopoverOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl glass-modal p-1.5 z-50">
                    <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                      Appearance
                    </div>
                    {themes.map((opt) => {
                      const active = opt.id === theme;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setTheme(opt.id);
                            setThemePopoverOpen(false);
                          }}
                          className={cn(
                            'w-full flex items-center justify-between rounded-xl px-2.5 py-2 min-h-[42px] text-left text-xs font-medium transition-colors cursor-pointer',
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                          )}
                        >
                          <span className="flex items-center gap-2">
                            {opt.style === 'glass' ? (
                              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                            ) : (
                              <Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            )}
                            <span>{opt.label}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 px-4 py-5 pb-24 max-lg:pb-[calc(6rem+env(safe-area-inset-bottom))] lg:px-10 lg:py-8 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Floating Apple Liquid Glass Pill Dock (< lg) */}
      <nav
        aria-label="Mobile dock"
        className="fixed inset-x-3 z-40 lg:hidden pointer-events-none"
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="pointer-events-auto mx-auto max-w-md rounded-full glass-dock px-2 py-1.5 flex items-center justify-between gap-1">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn(
                'flex-1 min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[10px] font-medium transition-all',
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )
            }
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>Overview</span>
          </NavLink>

          <NavLink
            to="/questions"
            className={({ isActive }) =>
              cn(
                'flex-1 min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[10px] font-medium transition-all',
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )
            }
          >
            <BookOpen className="w-4 h-4" />
            <span>Bank</span>
          </NavLink>

          <NavLink
            to="/math-lab"
            className={({ isActive }) =>
              cn(
                'flex-1 min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[10px] font-medium transition-all',
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )
            }
          >
            <Calculator className="w-4 h-4" />
            <span>Math</span>
          </NavLink>

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              'flex-1 min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[10px] font-medium transition-all cursor-pointer',
              moreOpen || isSecondaryRouteActive
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
            aria-label="More modules and settings"
            aria-expanded={moreOpen}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span>More</span>
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className={cn(
              'flex-1 min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[10px] font-medium transition-all cursor-pointer',
              paletteOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
            aria-label="Search modules"
          >
            <Search className="w-4 h-4" />
            <span>Search</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Liquid Glass Bottom Sheet */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-end bg-[var(--bg-overlay)] backdrop-blur-sm"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More navigation and preferences"
        >
          <div
            className="w-full rounded-t-3xl glass-modal max-h-[85vh] overflow-y-auto px-5 pt-3"
            style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto mb-3" />

            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)]">
                  QuantQuest
                </h2>
                <p className="text-xs text-[var(--text-muted)]">Modules, theme & offline sync</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                aria-label="Close sheet"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Secondary Routes */}
            <div className="grid grid-cols-2 gap-2.5 mb-5">
              {SECONDARY_MOBILE_ROUTES.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-2xl px-3.5 py-3 min-h-[48px] text-[13px] font-medium border transition-colors',
                        isActive
                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border-[var(--accent-border)]'
                          : 'bg-[var(--bg-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={cn(
                            'w-4 h-4 shrink-0',
                            isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>

            {/* 4-Theme Selector */}
            <div className="mb-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] mb-2">
                <Palette className="w-3.5 h-3.5" />
                <span>Theme</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {themes.map((opt) => {
                  const active = opt.id === theme;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={cn(
                        'flex items-center justify-between rounded-2xl px-3 py-2.5 min-h-[48px] border text-left transition-colors cursor-pointer',
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {opt.style === 'glass' ? (
                          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        ) : (
                          <Layers className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{opt.shortLabel}</div>
                          <div className="text-[10px] text-[var(--text-muted)] capitalize">
                            {opt.appearance}
                          </div>
                        </div>
                      </div>
                      {active && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Offline Sync, Install & Account */}
            <div className="space-y-2.5">
              <div className="rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={cn('w-2 h-2 rounded-full shrink-0', statusDotClass)} />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      {syncSummary}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {user?.email || 'Local mode · 1,769 questions cached'}
                    </div>
                  </div>
                </div>
                {pendingSyncCount > 0 && isOnline && user && (
                  <button
                    type="button"
                    onClick={() => void syncNow()}
                    disabled={isSyncing}
                    className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-1.5 min-h-[36px] text-xs font-medium text-[var(--accent)] cursor-pointer shrink-0"
                  >
                    Sync now
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {needRefresh && (
                  <button
                    type="button"
                    onClick={() => void applyUpdate()}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] px-4 py-3 min-h-[48px] text-xs font-medium text-[var(--tone-emerald)] cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Update offline app
                  </button>
                )}

                {!isInstalled && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      if (canInstall) {
                        void promptInstall();
                      } else {
                        setInstallHelpOpen(true);
                      }
                    }}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-3 min-h-[48px] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[var(--accent)]" />
                    {canInstall ? 'Install App' : 'Install Guide'}
                  </button>
                )}

                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void signOut();
                    }}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-3 min-h-[48px] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setAuthModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] text-[var(--accent-fg)] border border-[var(--accent-border)] px-4 py-3 min-h-[48px] text-xs font-medium cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    Sign In / Cloud Sync
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* Blocking auth modal if unauthenticated, or optional modal when user clicks Sign In */}
      {(mode === 'unauthenticated' || authModalOpen) && (
        <AuthModal blocking={mode === 'unauthenticated'} />
      )}

      {/* Offline Install Guide Modal */}
      {installHelpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-md p-4"
          onClick={() => setInstallHelpOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Install QuantQuest Offline App"
        >
          <div
            className="relative w-full max-w-md rounded-2xl glass-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setInstallHelpOpen(false)}
              className="absolute top-3.5 right-3.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              aria-label="Close install guide"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] flex items-center justify-center text-[var(--tone-emerald)] shrink-0">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                    Install QuantQuest
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Local PWA · 1,769 questions cached offline
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-[var(--text-secondary)]">
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5">
                  <div className="font-medium text-[var(--text-primary)] mb-1">macOS Safari</div>
                  <p>
                    In the top menu bar click{' '}
                    <strong className="text-[var(--text-primary)]">File → Add to Dock…</strong> to
                    install QuantQuest as a standalone Mac app.
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5">
                  <div className="font-medium text-[var(--text-primary)] mb-1">
                    Chrome / Edge / Brave
                  </div>
                  <p>
                    Click the <strong className="text-[var(--text-primary)]">Install</strong> icon
                    in the address bar or browser menu to install QuantQuest locally.
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5">
                  <div className="font-medium text-[var(--text-primary)] mb-1">
                    iPhone / iPad Safari
                  </div>
                  <p>
                    Tap <strong className="text-[var(--text-primary)]">Share → Add to Home Screen</strong>.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] px-3.5 py-2.5 text-xs text-[var(--tone-emerald)]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {offlineReady
                    ? 'Service worker active — modules, fonts, and all 1,769 questions are ready offline.'
                    : 'Caching assets for offline use — works without internet once loaded.'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
