import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  Calculator,
  Binary,
  Zap,
  CandlestickChart,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Flame,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useOffline } from '@/contexts/OfflineContext';
import { getTodayDateString, readLocalJSON, writeLocalJSON } from '@/lib/storage';
import {
  enqueueSyncMutation,
  getLocalActivityKey,
  getLocalProgressKey,
  readSyncQueue,
} from '@/lib/offlineSync';
import { Panel, MetricTile, Badge, Button } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

type ModuleTone = 'violet' | 'sky' | 'accent' | 'rose' | 'amber' | 'emerald';

interface HubModule {
  to: string;
  title: string;
  description: string;
  icon: typeof BookOpen;
  tone: ModuleTone;
  cta: string;
  stat: string;
}

const TONE_ICON_STYLES: Record<ModuleTone, string> = {
  violet: 'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] text-[var(--tone-violet)]',
  sky: 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]',
  accent: 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]',
  rose: 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]',
  amber: 'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]',
  emerald: 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]',
};

const MODULES: HubModule[] = [
  {
    to: '/questions',
    title: 'Question Bank',
    description:
      '1,769 probability, calculus, expected value & quant brainteasers cached offline with KaTeX rendering and AI Tutor.',
    icon: BookOpen,
    tone: 'violet',
    cta: 'Open bank',
    stat: '1,769 offline',
  },
  {
    to: '/tracks',
    title: 'Company Tracks',
    description:
      'Targeted assessment sets for Da Vinci, Mako, Maven & Susquehanna (SIG QE & PSA) with full walkthroughs.',
    icon: Building2,
    tone: 'sky',
    cta: 'Browse firms',
    stat: '5 tracks',
  },
  {
    to: '/math-lab',
    title: 'Execution Math',
    description:
      'Adaptive Lv. 1–100 progression with weakness targeting, classic timed drills, and head-to-head Bot Race.',
    icon: Calculator,
    tone: 'accent',
    cta: 'Start drill',
    stat: 'Adaptive + Bot',
  },
  {
    to: '/sequence-lab',
    title: 'Pattern Recognition',
    description:
      'Numerical and alphabetical sequence lab spanning arithmetic, primes, Fibonacci, mixed ops, and real series.',
    icon: Binary,
    tone: 'rose',
    cta: 'Open lab',
    stat: 'Open & MCQ',
  },
  {
    to: '/zap-n',
    title: 'Zap-N Suite',
    description:
      'Nine cognitive drills covering risk calibration, spatial planning, working memory, switching, and reaction speed.',
    icon: Zap,
    tone: 'amber',
    cta: 'Play suite',
    stat: '9 games',
  },
  {
    to: '/market',
    title: 'Market Making Desk',
    description:
      'EV & spread-execution simulations with hidden dice or cards, market events, sizing, and PnL verification.',
    icon: CandlestickChart,
    tone: 'emerald',
    cta: 'Open desk',
    stat: 'Dice & Cards',
  },
];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function HubPage() {
  const { user, isGuest } = useAuth();
  const { isOnline, pendingSyncCount } = useOffline();
  const [activityMap, setActivityMap] = useState<Record<string, boolean>>({});
  const [viewDate, setViewDate] = useState(() => new Date());
  const [checkingIn, setCheckingIn] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [solvedCount, setSolvedCount] = useState<number>(0);
  const [revisitCount, setRevisitCount] = useState<number>(0);

  const todayStr = getTodayDateString();

  const { greeting, formattedDate } = useMemo(() => {
    const now = new Date();
    const hour = now.getHours();
    const g = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const d = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(now);
    return { greeting: g, formattedDate: d };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadHubData() {
      const actKey = getLocalActivityKey(user?.id ?? null);
      const progKey = getLocalProgressKey(user?.id ?? null);

      // Instant local-first load (works 100% offline)
      const localAct = readLocalJSON<Record<string, boolean>>(actKey, {});
      const localProg = readLocalJSON<Record<string, { solved?: boolean; revisit?: boolean }>>(progKey, {});
      if (!active) return;
      setActivityMap(localAct);
      const localEntries = Object.values(localProg);
      setSolvedCount(localEntries.filter((p) => p.solved).length);
      setRevisitCount(localEntries.filter((p) => p.revisit).length);

      if (!user || !isOnline) return;

      try {
        const [logsRes, progRes] = await Promise.all([
          supabase.from('activity_logs').select('checkin_date').eq('user_id', user.id),
          supabase
            .from('question_progress')
            .select('question_title, is_solved, is_revisit')
            .eq('user_id', user.id),
        ]);

        if (!active) return;

        const queued = readSyncQueue().filter((m) => m.user_id === user.id);

        if (!logsRes.error && logsRes.data) {
          const map: Record<string, boolean> = {};
          for (const row of logsRes.data) {
            if (row.checkin_date) map[row.checkin_date] = true;
          }
          for (const q of queued) {
            if (q.type === 'activity_log') map[q.checkin_date] = true;
          }
          setActivityMap(map);
          writeLocalJSON(actKey, map);
        }

        if (!progRes.error && progRes.data) {
          const mergedProg: Record<string, { solved: boolean; revisit: boolean }> = {};
          for (const row of progRes.data) {
            if (row.question_title) {
              mergedProg[row.question_title] = {
                solved: Boolean(row.is_solved),
                revisit: Boolean(row.is_revisit),
              };
            }
          }
          for (const q of queued) {
            if (q.type === 'question_progress') {
              mergedProg[q.question_title] = {
                solved: q.is_solved,
                revisit: q.is_revisit,
              };
            }
          }
          const mergedEntries = Object.values(mergedProg);
          setSolvedCount(mergedEntries.filter((p) => p.solved).length);
          setRevisitCount(mergedEntries.filter((p) => p.revisit).length);
          writeLocalJSON(progKey, mergedProg);
        }
      } catch {
        // Stay on local cached metrics when offline
      }
    }

    void loadHubData();
    return () => {
      active = false;
    };
  }, [user, isOnline]);

  const { streak, totalDays } = useMemo(() => {
    const keys = Object.keys(activityMap).filter((k) => activityMap[k]);
    let s = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (let i = 0; i < 365; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (activityMap[key]) s++;
      else if (i === 0) continue;
      else break;
    }

    return { streak: s, totalDays: keys.length };
  }, [activityMap]);

  async function handleCheckIn() {
    if (activityMap[todayStr] || checkingIn) return;
    setSyncError(null);
    setCheckingIn(true);

    const actKey = getLocalActivityKey(user?.id ?? null);
    const next = { ...activityMap, [todayStr]: true };
    setActivityMap(next);
    writeLocalJSON(actKey, next);

    if (!user) {
      setCheckingIn(false);
      return;
    }

    const queueCheckIn = () => {
      enqueueSyncMutation({
        type: 'activity_log',
        user_id: user.id,
        checkin_date: todayStr,
        queuedAt: Date.now(),
      });
    };

    if (!isOnline) {
      queueCheckIn();
      setCheckingIn(false);
      return;
    }

    try {
      const { error } = await supabase
        .from('activity_logs')
        .insert({ user_id: user.id, checkin_date: todayStr });

      if (error && error.code !== '23505') {
        queueCheckIn();
      }
    } catch {
      queueCheckIn();
    }
    setCheckingIn(false);
  }

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const checkedInToday = Boolean(activityMap[todayStr]);

  const hubBadge = !isOnline
    ? pendingSyncCount > 0
      ? `Offline · ${pendingSyncCount} queued`
      : 'Offline ready'
    : user
      ? 'Cloud sync active'
      : isGuest
        ? 'Local offline mode'
        : 'Workspace';

  const checkInButtonContent = checkedInToday ? (
    <>
      <CheckCircle2 className="w-4 h-4 shrink-0" />
      <span>Checked in today</span>
    </>
  ) : checkingIn ? (
    <span>Logging check-in...</span>
  ) : (
    <>
      <Flame className="w-4 h-4 shrink-0" />
      <span>Log daily check-in</span>
    </>
  );

  return (
    <div>
      {/* Calm Claude-style editorial welcome header */}
      <header className="mb-6 pb-5 border-b border-[var(--border-subtle)] flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 mb-2.5">
            <Badge tone={isOnline && user ? 'emerald' : 'amber'}>{hubBadge}</Badge>
            <span className="text-xs font-medium text-[var(--text-muted)]">{formattedDate}</span>
          </div>
          <h1 className="font-editorial text-3xl sm:text-[2.15rem] font-medium tracking-[-0.02em] leading-[1.15] text-[var(--text-primary)]">
            {greeting}
            <span className="text-[var(--accent)]">.</span>
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Your offline-first quant workspace — review probability problems, sharpen mental math, or run market-making drills.
          </p>
        </div>

        {/* Prominent above-the-fold Check-In CTA on mobile & tablet */}
        <div className="xl:hidden w-full sm:w-auto shrink-0">
          <Button
            type="button"
            variant={checkedInToday ? 'secondary' : 'primary'}
            size="lg"
            className={cn(
              'w-full sm:w-auto min-h-[44px]',
              checkedInToday &&
                'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)] disabled:opacity-90'
            )}
            disabled={checkedInToday || checkingIn}
            onClick={handleCheckIn}
          >
            {checkInButtonContent}
          </Button>
        </div>
      </header>

      {/* Streamlined 3-tile KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
        <MetricTile
          label="Active Streak"
          value={streak}
          sublabel={streak === 1 ? 'day' : 'days'}
          tone={streak > 0 ? 'amber' : 'default'}
          className="col-span-2 sm:col-span-1"
        />
        <MetricTile
          label="Bank Solved"
          value={solvedCount}
          sublabel={revisitCount > 0 ? `${revisitCount} to revisit` : 'problems'}
          tone="violet"
        />
        <MetricTile
          label="Active Days"
          value={totalDays}
          sublabel="logged"
          tone="emerald"
        />
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Modules Launchpad */}
        <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
          {MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <Link
                key={mod.to}
                to={mod.to}
                className="group relative rounded-2xl glass-surface p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] active:scale-[0.99]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div
                      className={cn(
                        'w-10 h-10 rounded-xl border flex items-center justify-center transition-transform duration-200 group-hover:scale-105',
                        TONE_ICON_STYLES[mod.tone]
                      )}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <Badge tone={mod.tone}>{mod.stat}</Badge>
                  </div>

                  <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)] tracking-[-0.01em] mb-1.5">
                    {mod.title}
                  </h2>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] mb-5">
                    {mod.description}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3.5 border-t border-[var(--border-subtle)]">
                  <span className="text-xs font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors">
                    {mod.cta}
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                </div>
              </Link>
            );
          })}
        </div>

        {/* Daily Streak & Suggested Session Sidebar */}
        <div className="xl:col-span-4 space-y-4">
          <Panel accent="accent">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Flame className="w-4 h-4 text-[var(--tone-amber)]" />
                  Daily Streak
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Daily practice log
                </p>
              </div>
              <div className="flex items-center rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month - 1, 1))}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono text-xs font-medium text-[var(--text-primary)] min-w-[72px] text-center px-1">
                  {MONTH_NAMES[month]} {year}
                </span>
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month + 1, 1))}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 mb-2 text-center font-mono text-[11px] font-medium text-[var(--text-muted)]">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <div key={i}>{d}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5 mb-5">
              {Array.from({ length: firstDayIndex }).map((_, i) => (
                <div key={`pad-${i}`} className="aspect-square" />
              ))}
              {Array.from({ length: daysInMonth }, (_, idx) => {
                const day = idx + 1;
                const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const active = Boolean(activityMap[key]);
                const isToday = key === todayStr;

                return (
                  <div
                    key={key}
                    className={cn(
                      'aspect-square rounded-lg flex items-center justify-center font-mono text-xs font-medium transition-colors border',
                      active
                        ? 'bg-[var(--accent)] border-[var(--accent-border)] text-[var(--accent-fg)] shadow-sm'
                        : isToday
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                    )}
                  >
                    {day}
                  </div>
                );
              })}
            </div>

            {syncError && (
              <p className="mb-3 text-xs text-[var(--tone-rose)] font-mono">Sync error: {syncError}</p>
            )}

            <Button
              type="button"
              variant={checkedInToday ? 'secondary' : 'primary'}
              size="lg"
              className={cn(
                'w-full min-h-[44px]',
                checkedInToday &&
                  'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)] disabled:opacity-90'
              )}
              disabled={checkedInToday || checkingIn}
              onClick={handleCheckIn}
            >
              {checkInButtonContent}
            </Button>
          </Panel>

          <Panel>
            <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-3">
              Suggested Session
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[var(--text-secondary)] leading-relaxed">
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-xs font-medium text-[var(--accent)] pt-0.5">1.</span>
                <span>Warm up with 60s of Execution Math &amp; Pattern Recognition.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-xs font-medium text-[var(--tone-emerald)] pt-0.5">2.</span>
                <span>Run 10 rounds on the Market Making Desk with PnL verification on.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-xs font-medium text-[var(--tone-violet)] pt-0.5">3.</span>
                <span>Work through 3–5 unseen problems from Question Bank or Company Tracks.</span>
              </li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
