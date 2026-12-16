import React, { useEffect, useState } from 'react';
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
  Menu,
  X,
  Terminal,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  RefreshCw,
  Search,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useOffline } from '@/contexts/OfflineContext';
import { AuthModal } from '@/components/auth/AuthModal';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { cn } from '@/lib/cn';

interface NavItem {
  to: string;
  label: string;
  code: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Desk Overview', code: 'HUB', icon: LayoutDashboard, accent: 'text-sky-400', end: true },
  { to: '/questions', label: 'Question Bank', code: 'QBK', icon: BookOpen, accent: 'text-violet-400' },
  { to: '/tracks', label: 'Company Tracks', code: 'TRK', icon: Building2, accent: 'text-indigo-400' },
  { to: '/math-lab', label: 'Execution Math', code: 'MTH', icon: Calculator, accent: 'text-sky-400' },
  { to: '/sequence-lab', label: 'Pattern Lab', code: 'SEQ', icon: Binary, accent: 'text-rose-400' },
  { to: '/zap-n', label: 'Zap-N Suite', code: 'ZAP', icon: Zap, accent: 'text-amber-400' },
  { to: '/market', label: 'Market Making', code: 'MKT', icon: CandlestickChart, accent: 'text-emerald-400' },
];

function getRouteLabel(pathname: string): string {
  if (pathname === '/') return 'DESK // OVERVIEW';
  if (pathname.startsWith('/questions')) return 'MODULE // QUESTION BANK';
  if (pathname.startsWith('/tracks')) return 'MODULE // COMPANY TRACKS';
  if (pathname.startsWith('/math-lab')) return 'MODULE // EXECUTION MATH';
  if (pathname.startsWith('/sequence-lab')) return 'MODULE // PATTERN RECOGNITION';
  if (pathname.startsWith('/zap-n')) return 'SUITE // ZAP-N BATTERY';
  if (pathname.startsWith('/market')) return 'DESK // MARKET MAKING';
  return 'QUANTQUEST // TERMINAL';
}

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const { user, mode, isGuest, authModalOpen, setAuthModalOpen, signOut } = useAuth();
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-[#06090f] flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 rounded-full border-2 border-slate-800 border-t-sky-400 animate-spin" />
        <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-500">
          Initializing QuantQuest Terminal...
        </p>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#080d16] border-r border-slate-800/80">
      <div className="h-12 px-4 flex items-center justify-between border-b border-slate-800/80 pwa-drag-region pwa-titlebar-pad-left">
        <NavLink
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5 group pwa-no-drag"
        >
          <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 group-hover:bg-sky-500/20 transition-colors">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-slate-100 leading-none">
              QUANT<span className="text-sky-400">QUEST</span>
            </div>
            <div className="text-[9px] font-mono uppercase tracking-[0.2em] text-slate-500 mt-0.5">
              V2.0 TERMINAL
            </div>
          </div>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        <div className="px-2.5 pb-2 text-[10px] font-mono uppercase tracking-[0.18em] text-slate-600">
          Modules
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold transition-all border',
                  isActive
                    ? 'bg-slate-800/80 text-slate-50 border-slate-700/80 shadow-sm'
                    : 'text-slate-400 border-transparent hover:bg-slate-900/80 hover:text-slate-200'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        'w-4 h-4 transition-colors',
                        isActive ? item.accent : 'text-slate-500'
                      )}
                    />
                    <span>{item.label}</span>
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[10px] tracking-wider',
                      isActive ? 'text-slate-300' : 'text-slate-600'
                    )}
                  >
                    {item.code}
                  </span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-800/80 space-y-2.5">
        <div className="rounded-lg bg-[#0c121e] border border-slate-800/80 px-3 py-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">
              Data Sync
            </span>
            {!isOnline ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold text-amber-400">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                OFFLINE
              </span>
            ) : isSyncing ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold text-sky-400">
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                SYNCING
              </span>
            ) : user ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                CLOUD
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold text-amber-400">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                LOCAL
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300 truncate">
            {!isOnline ? (
              <>
                <CloudOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate font-mono text-[11px]">
                  {pendingSyncCount > 0
                    ? `${pendingSyncCount} change${pendingSyncCount === 1 ? '' : 's'} queued`
                    : user?.email || 'Offline Local Mode'}
                </span>
              </>
            ) : user ? (
              <>
                <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate font-mono text-[11px]">{user.email}</span>
              </>
            ) : (
              <>
                <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate font-mono text-[11px]">Local Offline Mode</span>
              </>
            )}
          </div>
          {pendingSyncCount > 0 && isOnline && user && (
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={isSyncing}
              className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 px-2 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-sky-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={cn('w-3 h-3', isSyncing && 'animate-spin')} />
              Sync {pendingSyncCount} Pending
            </button>
          )}
        </div>

        {needRefresh && (
          <button
            type="button"
            onClick={() => void applyUpdate()}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-3 py-2 text-xs font-semibold text-emerald-300 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Update Offline App
          </button>
        )}

        {!isInstalled && (
          canInstall ? (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-3 py-2 text-xs font-semibold text-emerald-300 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Install Offline App
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setInstallHelpOpen(true)}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              Install for Offline
            </button>
          )
        )}

        {user ? (
          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 px-3 py-2 text-xs font-semibold text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-sky-600/15 hover:bg-sky-600/25 border border-sky-500/30 px-3 py-2 text-xs font-semibold text-sky-400 transition-colors cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            Sign In / Cloud Sync
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#06090f] bg-terminal-grid text-slate-200 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-30 h-12 bg-[#06090f]/90 backdrop-blur-md border-b border-slate-800/80 px-4 lg:px-8 flex items-center justify-between gap-4 pwa-drag-region pwa-titlebar-pad-right">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 pwa-no-drag"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-slate-400 truncate">
              {getRouteLabel(location.pathname)}
            </span>
          </div>

          <div className="flex items-center gap-3 pwa-no-drag">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0c121e] hover:bg-slate-800/80 border border-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Quick Jump</span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 text-slate-500">
                ⌘K
              </kbd>
            </button>
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Install App
              </button>
            )}
            {isGuest && isOnline && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-400 hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                Guest Mode · Sign In
              </button>
            )}
            <div className="hidden md:flex items-center gap-2 font-mono text-[11px] text-slate-400">
              {!isOnline ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <span className="text-amber-300">
                    {pendingSyncCount > 0 ? `OFFLINE · ${pendingSyncCount} QUEUED` : 'OFFLINE MODE'}
                  </span>
                </>
              ) : isSyncing ? (
                <>
                  <RefreshCw className="w-3 h-3 text-sky-400 animate-spin" />
                  <span className="text-sky-300">SYNCING</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span className="text-slate-400">
                    {offlineReady ? 'OFFLINE READY' : 'DESK ONLINE'}
                  </span>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8 max-w-[1480px] w-full mx-auto">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* Blocking auth modal if unauthenticated, or optional modal when user clicks Sign In */}
      {(mode === 'unauthenticated' || authModalOpen) && (
        <AuthModal blocking={mode === 'unauthenticated'} />
      )}

      {/* Offline Install Guide Modal (for Safari / browsers without beforeinstallprompt) */}
      {installHelpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090f]/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install QuantQuest Offline App"
        >
          <div className="relative w-full max-w-md rounded-2xl bg-[#0c121e] border border-slate-800 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
            <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-sky-400 to-violet-500" />
            <button
              type="button"
              onClick={() => setInstallHelpOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
              aria-label="Close install guide"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">Install QuantQuest Offline</h3>
                  <p className="text-[11px] font-mono text-slate-500 uppercase tracking-wider">
                    100% Local PWA · 1,769 Questions Cached
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-300">
                <div className="rounded-lg bg-[#070b13] border border-slate-800/80 p-3">
                  <div className="font-semibold text-slate-100 mb-1">macOS Safari</div>
                  <p className="text-slate-400">
                    In the top menu bar click <strong className="text-slate-200">File → Add to Dock…</strong> to install QuantQuest as a standalone Mac app.
                  </p>
                </div>
                <div className="rounded-lg bg-[#070b13] border border-slate-800/80 p-3">
                  <div className="font-semibold text-slate-100 mb-1">Chrome / Edge / Brave</div>
                  <p className="text-slate-400">
                    Click the <strong className="text-slate-200">Install</strong> icon in the address bar (or menu → <strong className="text-slate-200">Cast, save, and share → Install page as app</strong>).
                  </p>
                </div>
                <div className="rounded-lg bg-[#070b13] border border-slate-800/80 p-3">
                  <div className="font-semibold text-slate-100 mb-1">iPhone / iPad Safari</div>
                  <p className="text-slate-400">
                    Tap <strong className="text-slate-200">Share → Add to Home Screen</strong>.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>
                  {offlineReady
                    ? 'Service worker active — all modules, fonts, and 1,769 questions are precached for offline use.'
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
