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
import { Panel, MetricTile, Badge, Button, PageHeader } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

const MODULES = [
  {
    to: '/questions',
    code: 'QBK-01',
    title: 'Question Bank',
    description:
      '1,769 probability, calculus, expected value & quant brainteasers cached offline with KaTeX rendering, mastery tracking, and Gemini AI Tutor.',
    icon: BookOpen,
    accent: 'violet' as const,
    iconBg: 'bg-violet-500/15 border-violet-500/30 text-violet-400',
    hoverBorder: 'hover:border-violet-500/50',
    cta: 'Open Bank',
    stat: '1,769 Offline',
  },
  {
    to: '/tracks',
    code: 'TRK-02',
    title: 'Company Tracks',
    description:
      '2,700+ targeted assessment problems across Da Vinci, Mako, Maven & Susquehanna (SIG QE & PSA) with full solutions.',
    icon: Building2,
    accent: 'sky' as const,
    iconBg: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400',
    hoverBorder: 'hover:border-indigo-500/50',
    cta: 'Select Firm',
    stat: '5 Tracks',
  },
  {
    to: '/math-lab',
    code: 'MTH-03',
    title: 'Execution Math',
    description:
      'Adaptive Lv. 1–100 progression with cognitive-load scoring & weakness targeting, plus Classic Drills and Bot Race.',
    icon: Calculator,
    accent: 'sky' as const,
    iconBg: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    hoverBorder: 'hover:border-sky-500/50',
    cta: 'Launch Drill',
    stat: 'Adaptive + Bot',
  },
  {
    to: '/sequence-lab',
    code: 'SEQ-04',
    title: 'Pattern Recognition',
    description:
      'Numerical and alphabetical sequence prediction lab covering arithmetic, primes, Fibonacci, mixed ops, and real-world series.',
    icon: Binary,
    accent: 'rose' as const,
    iconBg: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
    hoverBorder: 'hover:border-rose-500/50',
    cta: 'Launch Lab',
    stat: 'Open & MCQ',
  },
  {
    to: '/zap-n',
    code: 'ZAP-05',
    title: 'Zap-N Suite',
    description:
      'Complete 9-game cognitive gauntlet testing risk calibration, spatial planning, working memory, switching, and reaction timing.',
    icon: Zap,
    accent: 'amber' as const,
    iconBg: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
    hoverBorder: 'hover:border-amber-500/50',
    cta: 'Enter Battery',
    stat: '9 Games',
  },
  {
    to: '/market',
    code: 'MKT-06',
    title: 'Market Making Desk',
    description:
      'EV & spread-execution simulations with hidden dice/cards, stochastic market events, inventory sizing, and PnL verification.',
    icon: CandlestickChart,
    accent: 'emerald' as const,
    iconBg: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    hoverBorder: 'hover:border-emerald-500/50',
    cta: 'Open Desk',
    stat: 'Dice & Cards',
  },
];

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function HubPage() {
  const { user, isGuest } = useAuth();
  const { isOnline, pendingSyncCount } = useOffline();
  const [activityMap, setActivityMap] = useState<Record<string, boolean>>({});
  const [viewDate, setViewDate] = useState(() => new Date());
  const [checkingIn, setCheckingIn] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [solvedCount, setSolvedCount] = useState<number>(0);

  const todayStr = getTodayDateString();

  useEffect(() => {
    let active = true;

    async function loadHubData() {
      const actKey = getLocalActivityKey(user?.id ?? null);
      const progKey = getLocalProgressKey(user?.id ?? null);

      // Instant local-first load (works 100% offline)
      const localAct = readLocalJSON<Record<string, boolean>>(actKey, {});
      const localProg = readLocalJSON<Record<string, { solved?: boolean }>>(progKey, {});
      if (!active) return;
      setActivityMap(localAct);
      setSolvedCount(Object.values(localProg).filter((p) => p.solved).length);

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
          setSolvedCount(Object.values(mergedProg).filter((p) => p.solved).length);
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
      ? `Offline · ${pendingSyncCount} Queued`
      : 'Offline Ready'
    : user
      ? 'Cloud Sync Active'
      : isGuest
        ? 'Local Offline Mode'
        : 'Terminal';

  return (
    <div>
      <PageHeader
        title="QUANT"
        accentWord="DESK"
        subtitle="Institutional quantitative trading & interview preparation terminal"
        badge={hubBadge}
        badgeTone={isOnline && user ? 'emerald' : 'amber'}
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
        <MetricTile
          label="Active Streak"
          value={streak}
          sublabel={streak === 1 ? 'DAY' : 'DAYS'}
          tone={streak > 0 ? 'amber' : 'default'}
        />
        <MetricTile label="Total Active Days" value={totalDays} sublabel="LOGGED" tone="sky" />
        <MetricTile
          label="Bank Solved"
          value={solvedCount}
          sublabel="PROBLEMS"
          tone="violet"
        />
        <MetricTile label="Training Modules" value={6} sublabel="20 SUB-DRILLS" tone="emerald" />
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
                className={cn(
                  'group relative rounded-xl bg-[#0c121e] border border-slate-800/90 p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0f1727]',
                  mod.hoverBorder
                )}
              >
                <div>
                  <div className="flex items-start justify-between mb-4">
                    <div
                      className={cn(
                        'w-10 h-10 rounded-lg border flex items-center justify-center transition-transform group-hover:scale-105',
                        mod.iconBg
                      )}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={mod.accent}>{mod.stat}</Badge>
                      <span className="font-mono text-[10px] text-slate-600">{mod.code}</span>
                    </div>
                  </div>

                  <h2 className="text-lg font-bold text-slate-100 tracking-tight mb-1.5 group-hover:text-white">
                    {mod.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-400 mb-5">{mod.description}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-800/70">
                  <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-slate-400 group-hover:text-slate-100 transition-colors">
                    {mod.cta}
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-sky-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                </div>
              </Link>
            );
          })}
        </div>

        {/* Consistency Log Sidebar */}
        <div className="xl:col-span-4 space-y-4">
          <Panel accent="sky">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-400" />
                  Consistency Log
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Daily check-in & streak telemetry
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-[#06090f] border border-slate-800 px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month - 1, 1))}
                  className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] font-bold text-sky-400 w-18 text-center">
                  {MONTH_NAMES[month]} {year}
                </span>
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month + 1, 1))}
                  className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 mb-2 text-center font-mono text-[10px] font-semibold text-slate-600">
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
                      'aspect-square rounded-md flex items-center justify-center font-mono text-[11px] font-semibold transition-all border',
                      active
                        ? 'bg-sky-600 border-sky-400/70 text-white shadow-[0_0_12px_rgba(56,189,248,0.3)]'
                        : isToday
                          ? 'bg-slate-800/80 border-sky-500/50 text-sky-300'
                          : 'bg-[#06090f]/80 border-slate-800/70 text-slate-500'
                    )}
                  >
                    {day}
                  </div>
                );
              })}
            </div>

            {syncError && (
              <p className="mb-3 text-[11px] text-rose-400 font-mono">Sync error: {syncError}</p>
            )}

            <Button
              type="button"
              variant={checkedInToday ? 'emerald' : 'primary'}
              size="lg"
              className="w-full"
              disabled={checkedInToday || checkingIn}
              onClick={handleCheckIn}
            >
              {checkedInToday ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Checked In Today
                </>
              ) : checkingIn ? (
                'Logging Session...'
              ) : (
                'Log Daily Check-In'
              )}
            </Button>
          </Panel>

          <Panel className="bg-[#090f1a]">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500 mb-2">
              Quick Protocol
            </div>
            <ul className="space-y-2 text-xs text-slate-400">
              <li className="flex items-start gap-2">
                <span className="font-mono text-sky-400">01</span>
                <span>Warm up with 60s of Execution Math &amp; Pattern Lab.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-emerald-400">02</span>
                <span>Run 10 rounds on the Market Making Desk with PnL Verification on.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-violet-400">03</span>
                <span>Solve 3–5 unseen problems from the Question Bank or Company Tracks.</span>
              </li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
