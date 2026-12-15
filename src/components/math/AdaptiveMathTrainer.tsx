import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUp,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Gauge,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Lock,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  LOOKAHEAD_QUEUE_SIZE,
  applyRoundOutcome,
  buildLookaheadQueue,
  calibrateProfileLevel,
  computeOverallSkillLevel,
  computeOverallWarmRatio,
  computeWindowStats,
  createDefaultProfile,
  evaluateAttempt,
  getActiveSkills,
  getComboTier,
  getTopWeaknessTags,
} from '@/lib/adaptiveMath/engine';
import {
  loadLocalAdaptiveProfile,
  persistAdaptiveProfile,
  syncAdaptiveProfileWithCloud,
} from '@/lib/adaptiveMath/sync';
import { useAuth } from '@/contexts/AuthContext';
import { useOffline } from '@/contexts/OfflineContext';
import {
  ALL_SKILLS,
  SKILL_META,
  SPEED_PRESETS,
  TAG_LABELS,
  type AdaptiveProblem,
  type AdaptiveProfileState,
  type ComboTier,
  type QuestionAttemptResult,
  type RoundOutcomeSummary,
  type SkillId,
  type SpeedTargetPreset,
} from '@/lib/adaptiveMath/types';
import { Badge, Button, MetricTile, Panel } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

type TrainerView = 'dashboard' | 'playing' | 'summary';
type StatWindow = 'all' | 'month' | 'week' | 'today';

function formatWorkload(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function comboTierBadgeTone(tier: ComboTier): 'sky' | 'emerald' | 'amber' | 'violet' {
  switch (tier) {
    case 'Ultra':
      return 'violet';
    case 'Hyper':
      return 'amber';
    case 'Super':
      return 'emerald';
    default:
      return 'sky';
  }
}

function PercentileDial({
  percentile,
  threshold,
  adjective,
  hasSolved,
}: {
  percentile: number;
  threshold: number;
  adjective: string;
  hasSolved: boolean;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, percentile)) * 100);
  const threshPct = Math.round(threshold * 100);
  const r = 46;
  const circ = 2 * Math.PI * r;
  const strokeDashoffset = circ * (1 - pct / 100);

  const color = !hasSolved
    ? '#475569'
    : pct >= threshPct
      ? '#10b981'
      : pct >= threshPct - 15
        ? '#f59e0b'
        : '#38bdf8';

  const angleRad = ((threshPct / 100) * 360 - 90) * (Math.PI / 180);
  const mx = 56 + r * Math.cos(angleRad);
  const my = 56 + r * Math.sin(angleRad);

  return (
    <div className="relative flex flex-col items-center">
      <svg className="h-32 w-32" viewBox="0 0 112 112">
        <circle cx="56" cy="56" r={r} fill="none" stroke="#1e293b" strokeWidth="8" />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={strokeDashoffset}
          transform="rotate(-90 56 56)"
          className="transition-all duration-500"
        />
        <circle cx={mx} cy={my} r="3.5" fill="#f8fafc" stroke="#06090f" strokeWidth="1.5" />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-2xl font-black text-slate-50 tabular-nums">
          {!hasSolved ? '—' : `${pct}%`}
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-slate-500">
          SPEED
        </span>
      </div>
      <span className="mt-1 font-mono text-[11px] font-semibold text-slate-300">
        {hasSolved ? `${adjective} speed` : `Target ≥ ${threshPct}th`}
      </span>
    </div>
  );
}

export function AdaptiveMathTrainer() {
  const { user } = useAuth();
  const { isOnline } = useOffline();
  const userId = user?.id ?? null;

  const [profile, setProfile] = useState<AdaptiveProfileState>(() =>
    loadLocalAdaptiveProfile(userId)
  );
  const [cloudStatus, setCloudStatus] = useState<'local' | 'syncing' | 'synced' | 'queued'>(() =>
    userId ? (isOnline ? 'synced' : 'queued') : 'local'
  );
  const [view, setView] = useState<TrainerView>('dashboard');
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calibrateLevel, setCalibrateLevel] = useState<number>(() =>
    Math.max(1, Math.floor(computeOverallSkillLevel(loadLocalAdaptiveProfile(userId))))
  );
  const [statWindow, setStatWindow] = useState<StatWindow>('all');
  const [chartScope, setChartScope] = useState<'session' | 'all'>('all');

  // 35-problem lookahead queue (mirrors live MathTrainer.ai queue)
  const [lookaheadQueue, setLookaheadQueue] = useState<AdaptiveProblem[]>(() =>
    buildLookaheadQueue(loadLocalAdaptiveProfile(userId), LOOKAHEAD_QUEUE_SIZE)
  );

  // Active round state
  const [activeQueue, setActiveQueue] = useState<AdaptiveProblem[]>([]);
  const [comboGoal, setComboGoal] = useState<number>(3);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [correctTransition, setCorrectTransition] = useState(false);
  const [timeRemainingFrac, setTimeRemainingFrac] = useState(1);
  const [timeRemainingSec, setTimeRemainingSec] = useState(15);
  const [roundWorkload, setRoundWorkload] = useState(0);

  // Post-round summary state
  const [lastSummary, setLastSummary] = useState<RoundOutcomeSummary | null>(null);
  const [expandedAttemptIdx, setExpandedAttemptIdx] = useState<number | null>(null);

  const attemptsRef = useRef<QuestionAttemptResult[]>([]);
  const questionStartRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const activeQueueRef = useRef<AdaptiveProblem[]>([]);
  const currentIndexRef = useRef<number>(0);
  const profileRef = useRef<AdaptiveProfileState>(profile);
  const viewRef = useRef<TrainerView>(view);
  const finishedRoundRef = useRef<boolean>(false);
  const lockedCorrectRef = useRef<boolean>(false);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const commitProfile = useCallback(
    (next: AdaptiveProfileState) => {
      const stamped: AdaptiveProfileState = {
        ...next,
        updatedAt: Date.now(),
      };
      setProfile(stamped);
      if (userId) {
        setCloudStatus(isOnline ? 'syncing' : 'queued');
      } else {
        setCloudStatus('local');
      }
      void persistAdaptiveProfile(stamped, userId).then((res) => {
        setCloudStatus(res);
      });
    },
    [userId, isOnline]
  );

  // Reload user-scoped profile & sync with Supabase on auth/online changes
  useEffect(() => {
    let active = true;
    const local = loadLocalAdaptiveProfile(userId);
    if (viewRef.current !== 'playing') {
      setProfile(local);
      setLookaheadQueue(buildLookaheadQueue(local, LOOKAHEAD_QUEUE_SIZE));
    }

    if (!userId) {
      setCloudStatus('local');
      return;
    }

    if (!isOnline) {
      setCloudStatus('queued');
      return;
    }

    setCloudStatus('syncing');
    void syncAdaptiveProfileWithCloud(userId, local).then(({ profile: synced, source }) => {
      if (!active) return;
      if (source === 'cloud' && viewRef.current !== 'playing') {
        setProfile(synced);
        setLookaheadQueue(buildLookaheadQueue(synced, LOOKAHEAD_QUEUE_SIZE));
      }
      setCloudStatus('synced');
    });

    return () => {
      active = false;
    };
  }, [userId, isOnline]);

  const stopQuestionTimer = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearTransitionTimer = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopQuestionTimer();
      clearTransitionTimer();
    };
  }, [clearTransitionTimer, stopQuestionTimer]);

  const finalizeRound = useCallback(
    (finalAttempts: QuestionAttemptResult[]) => {
      if (finishedRoundRef.current) return;
      finishedRoundRef.current = true;
      lockedCorrectRef.current = false;
      stopQuestionTimer();
      clearTransitionTimer();

      const { nextProfile, summary } = applyRoundOutcome(profileRef.current, finalAttempts);
      commitProfile(nextProfile);
      setLastSummary(summary);
      setExpandedAttemptIdx(null);
      setLookaheadQueue(buildLookaheadQueue(nextProfile, LOOKAHEAD_QUEUE_SIZE));
      setView('summary');
    },
    [clearTransitionTimer, commitProfile, stopQuestionTimer]
  );

  const beginQuestionClock = useCallback(
    (problem: AdaptiveProblem) => {
      stopQuestionTimer();
      questionStartRef.current = performance.now();
      setTimeRemainingFrac(1);
      setTimeRemainingSec(problem.timeoutSec);

      const tick = () => {
        if (finishedRoundRef.current || lockedCorrectRef.current) return;
        const elapsedSec = (performance.now() - questionStartRef.current) / 1000;
        const leftSec = Math.max(0, problem.timeoutSec - elapsedSec);
        setTimeRemainingFrac(Math.max(0, leftSec / problem.timeoutSec));
        setTimeRemainingSec(leftSec);

        if (leftSec <= 0) {
          const timeoutAttempt = evaluateAttempt(problem, problem.timeoutSec, 'timeout');
          finalizeRound([...attemptsRef.current, timeoutAttempt]);
          return;
        }

        rafRef.current = window.requestAnimationFrame(tick);
      };

      rafRef.current = window.requestAnimationFrame(tick);
    },
    [finalizeRound, stopQuestionTimer]
  );

  const startRound = useCallback(() => {
    const goal = profileRef.current.combos.next;
    const pool =
      lookaheadQueue.length >= goal
        ? lookaheadQueue
        : buildLookaheadQueue(profileRef.current, LOOKAHEAD_QUEUE_SIZE);
    const roundSlice = pool.slice(0, goal);

    finishedRoundRef.current = false;
    lockedCorrectRef.current = false;
    attemptsRef.current = [];
    activeQueueRef.current = roundSlice;
    currentIndexRef.current = 0;

    setComboGoal(goal);
    setActiveQueue(roundSlice);
    setCurrentIndex(0);
    setAnswerInput('');
    setRoundWorkload(0);
    setCorrectTransition(false);
    setView('playing');

    if (roundSlice[0]) {
      beginQuestionClock(roundSlice[0]);
    }
  }, [beginQuestionClock, lookaheadQueue]);

  const abortCurrentQuestion = useCallback(() => {
    if (view !== 'playing' || finishedRoundRef.current || lockedCorrectRef.current) return;
    const problem = activeQueueRef.current[currentIndexRef.current];
    if (!problem) return;

    const elapsedSec = (performance.now() - questionStartRef.current) / 1000;
    const aborted = evaluateAttempt(problem, elapsedSec, 'aborted');
    finalizeRound([...attemptsRef.current, aborted]);
  }, [finalizeRound, view]);

  const handleDigitAction = useCallback(
    (action: string) => {
      if (finishedRoundRef.current || lockedCorrectRef.current) return;
      const problem = activeQueueRef.current[currentIndexRef.current];
      if (!problem) return;

      if (action === 'Escape') {
        abortCurrentQuestion();
        return;
      }
      if (action === 'Clear') {
        setAnswerInput('');
        return;
      }
      if (action === 'Backspace') {
        setAnswerInput((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
        return;
      }

      if (!/^[0-9]$/.test(action)) return;

      setAnswerInput((prev) => {
        const next = prev + action;
        if (next === String(problem.answer)) {
          // Exact match! Lock input, compute elapsed time immediately, and run MathTrainer's 400ms transition
          lockedCorrectRef.current = true;
          stopQuestionTimer();
          const elapsedSec = (performance.now() - questionStartRef.current) / 1000;
          const solved = evaluateAttempt(problem, elapsedSec, 'solved');
          const nextAttempts = [...attemptsRef.current, solved];
          attemptsRef.current = nextAttempts;
          setRoundWorkload((w) => Number((w + problem.alpha).toFixed(1)));
          setCorrectTransition(true);

          const nextIdx = currentIndexRef.current + 1;
          if (nextIdx >= activeQueueRef.current.length) {
            clearTransitionTimer();
            transitionTimerRef.current = window.setTimeout(() => {
              finalizeRound(nextAttempts);
            }, 320);
          } else {
            clearTransitionTimer();
            transitionTimerRef.current = window.setTimeout(() => {
              if (finishedRoundRef.current) return;
              currentIndexRef.current = nextIdx;
              setCurrentIndex(nextIdx);
              setAnswerInput('');
              setCorrectTransition(false);
              lockedCorrectRef.current = false;
              beginQuestionClock(activeQueueRef.current[nextIdx]);
            }, 400);
          }
        }
        return next;
      });
    },
    [abortCurrentQuestion, beginQuestionClock, clearTransitionTimer, finalizeRound, stopQuestionTimer]
  );

  // Global keyboard handler mirroring MathTrainer.ai uh() + Mh.key_down()
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (view === 'playing') {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          handleDigitAction('Escape');
        } else if (e.key === ' ') {
          e.preventDefault();
          handleDigitAction('Clear');
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          handleDigitAction('Backspace');
        } else if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          handleDigitAction(e.key);
        }
        return;
      }

      if (showCalibrate) return;

      if ((view === 'dashboard' || view === 'summary') && e.key === 'Enter' && !isInputFocused) {
        e.preventDefault();
        startRound();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigitAction, showCalibrate, startRound, view]);

  const toggleSkill = (skill: SkillId) => {
    const sk = profile.skills[skill];
    if (!sk.unlocked) {
      // Clicking a locked track unlocks & enables it manually
      const updated: AdaptiveProfileState = {
        ...profile,
        skills: {
          ...profile.skills,
          [skill]: { ...sk, unlocked: true, enabled: true },
        },
      };
      commitProfile(updated);
      setLookaheadQueue(buildLookaheadQueue(updated, LOOKAHEAD_QUEUE_SIZE));
      return;
    }

    const active = getActiveSkills(profile);
    if (sk.enabled && active.length <= 1) return;

    const updated: AdaptiveProfileState = {
      ...profile,
      skills: {
        ...profile.skills,
        [skill]: { ...sk, enabled: !sk.enabled },
      },
    };
    commitProfile(updated);
    setLookaheadQueue(buildLookaheadQueue(updated, LOOKAHEAD_QUEUE_SIZE));
  };

  const updateSettings = (patch: Partial<Pick<AdaptiveProfileState, 'speedPreset' | 'touchKeypad' | 'flipKeypad' | 'dailyGoalSec'>>) => {
    const updated: AdaptiveProfileState = { ...profile, ...patch };
    commitProfile(updated);
  };

  const handleApplyCalibration = () => {
    const updated = calibrateProfileLevel(profile, calibrateLevel);
    commitProfile(updated);
    setLookaheadQueue(buildLookaheadQueue(updated, LOOKAHEAD_QUEUE_SIZE));
    setShowCalibrate(false);
  };

  const handleResetProfile = () => {
    if (!window.confirm('Reset all Adaptive Trainer levels, weakness stats, and history?')) return;
    const fresh = createDefaultProfile(1.0);
    commitProfile(fresh);
    setLastSummary(null);
    setLookaheadQueue(buildLookaheadQueue(fresh, LOOKAHEAD_QUEUE_SIZE));
    setShowCalibrate(false);
  };

  const overallLevel = useMemo(() => computeOverallSkillLevel(profile), [profile]);
  const warmRatio = useMemo(() => computeOverallWarmRatio(profile), [profile]);
  const comboTier = getComboTier(profile.combos.next);
  const topWeaknesses = useMemo(() => getTopWeaknessTags(profile, 6), [profile]);
  const todayStats = useMemo(() => computeWindowStats(profile, 'today'), [profile]);
  const windowStats = useMemo(() => computeWindowStats(profile, statWindow), [profile, statWindow]);
  const todayProgressPct = Math.min(
    100,
    Math.round((todayStats.workload / Math.max(1, profile.dailyGoalSec)) * 100)
  );
  const activeProblem = activeQueue[currentIndex] ?? null;

  const upcomingSlice = useMemo(
    () => lookaheadQueue.slice(0, profile.combos.next),
    [lookaheadQueue, profile.combos.next]
  );

  const queuedTagPreview = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of upcomingSlice) {
      for (const t of q.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([tag]) => TAG_LABELS[tag as keyof typeof TAG_LABELS] ?? tag);
  }, [upcomingSlice]);

  const historyChartData = useMemo(() => {
    const filtered =
      chartScope === 'session'
        ? profile.history.filter((pt) => pt.sessionId === profile.sessionId)
        : profile.history;
    return filtered.slice(-25).map((pt) => ({
      round: `R${pt.round}`,
      overall: Number(pt.overallLevel.toFixed(1)),
      add: Number(pt.add.toFixed(1)),
      sub: Number(pt.sub.toFixed(1)),
      mul: Number(pt.mul.toFixed(1)),
      div: Number(pt.div.toFixed(1)),
      advanced: Number(pt.advanced.toFixed(1)),
    }));
  }, [chartScope, profile.history, profile.sessionId]);

  const keypadRows = profile.flipKeypad
    ? [
        ['7', '8', '9'],
        ['4', '5', '6'],
        ['1', '2', '3'],
      ]
    : [
        ['1', '2', '3'],
        ['4', '5', '6'],
        ['7', '8', '9'],
      ];

  // --- PLAYING VIEW ---
  if (view === 'playing' && activeProblem) {
    const urgent = timeRemainingFrac < 0.25;
    const warning = !urgent && timeRemainingFrac < 0.5;
    const timerBarColor = urgent ? 'bg-rose-500' : warning ? 'bg-amber-400' : 'bg-sky-400';
    const comboProgressPct = (currentIndex / Math.max(1, comboGoal)) * 100;

    return (
      <div className="mx-auto max-w-4xl py-2">
        {/* Top Combo HUD */}
        <div className="mb-4 rounded-xl border border-slate-800/90 bg-[#0c121e] px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Badge tone={comboTierBadgeTone(getComboTier(comboGoal))}>
                <Flame className="h-3 w-3" />
                {getComboTier(comboGoal)} Combo
              </Badge>
              <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
                {currentIndex + 1} / {comboGoal}
              </span>
              <div className="hidden sm:flex items-center gap-1">
                {activeQueue.map((q, idx) => (
                  <span
                    key={q.id}
                    className={cn(
                      'h-1.5 w-4 rounded-full transition-all',
                      idx < currentIndex
                        ? 'bg-emerald-400'
                        : idx === currentIndex
                          ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]'
                          : 'bg-slate-800'
                    )}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-slate-500">
                  Target
                </div>
                <div className="font-mono text-xs font-bold text-slate-200">
                  {SKILL_META[activeProblem.skill].short} · Lv.{Math.floor(activeProblem.estimatedLevel)}{' '}
                  <span className="text-slate-500">(α {activeProblem.alpha.toFixed(1)}s)</span>
                </div>
              </div>

              <div className="h-6 w-px bg-slate-800" />

              <div className="text-right">
                <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-slate-500">
                  Workload
                </div>
                <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                  +{roundWorkload.toFixed(1)}s
                </div>
              </div>

              <Button variant="ghost" size="sm" onClick={abortCurrentQuestion}>
                <HelpCircle className="h-3.5 w-3.5" />
                Tip / Abort (Esc)
              </Button>
            </div>
          </div>

          {/* Combo Completion Progress Bar */}
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${comboProgressPct}%` }}
            />
          </div>
        </div>

        {/* Main Execution Canvas */}
        <div
          className={cn(
            'relative overflow-hidden rounded-2xl border bg-[#0c121e] shadow-[0_20px_70px_rgba(0,0,0,0.6)] transition-colors duration-150',
            correctTransition
              ? 'border-emerald-500/70 bg-emerald-950/30'
              : urgent
                ? 'border-rose-500/40'
                : 'border-slate-800/90'
          )}
        >
          {/* Per-Question Countdown Bar (min 15s timeout floor) */}
          <div className="h-1.5 w-full bg-slate-900">
            <div
              className={cn('h-full transition-[background-color] duration-200', timerBarColor)}
              style={{ width: `${Math.max(0, Math.min(100, timeRemainingFrac * 100))}%` }}
            />
          </div>

          <div
            className={cn(
              'px-6 py-10 sm:px-10 sm:py-14 flex flex-col items-center text-center transition-opacity duration-300',
              correctTransition ? 'opacity-0' : 'opacity-100'
            )}
          >
            <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
              <Badge tone="neutral">{SKILL_META[activeProblem.skill].label}</Badge>
              {activeProblem.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 font-mono text-[10px] text-slate-500"
                >
                  {TAG_LABELS[tag]}
                </span>
              ))}
            </div>

            {/* Clickable Problem (click = abort & show mental math tip, exact MathTrainer.ai behavior) */}
            <button
              type="button"
              onClick={abortCurrentQuestion}
              title="Click or press Esc for step-by-step mental math tip"
              className="group my-4 cursor-pointer rounded-xl px-6 py-3 transition-colors hover:bg-slate-900/70 focus:outline-none"
            >
              {activeProblem.stacked ? (
                <div className="inline-flex flex-col items-end font-mono text-4xl font-black tracking-tight text-slate-50 sm:text-6xl tabular-nums">
                  <div>{activeProblem.stacked.top}</div>
                  <div className="border-b-2 border-slate-700 pb-2">
                    <span className="mr-3 text-sky-400">{activeProblem.stacked.op}</span>
                    {activeProblem.stacked.bottom}
                  </div>
                </div>
              ) : (
                <div className="font-mono text-5xl font-black tracking-tight text-slate-50 sm:text-7xl tabular-nums">
                  {activeProblem.eq}
                </div>
              )}
              <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-600 opacity-0 transition-opacity group-hover:opacity-100">
                Click or press Esc for step-by-step mental math tip
              </div>
            </button>

            {/* Live Answer Display (No Dead Ends: exact digits auto-submit, comma formatted) */}
            <div className="mt-3 flex min-h-[4.75rem] w-full max-w-sm items-center justify-center rounded-xl border border-slate-800 bg-[#06090f] px-6 py-3">
              <span
                className={cn(
                  'font-mono text-4xl font-black tracking-tight sm:text-5xl tabular-nums transition-colors',
                  correctTransition
                    ? 'text-emerald-400'
                    : answerInput
                      ? 'text-sky-400'
                      : 'text-slate-700'
                )}
              >
                {answerInput ? Number(answerInput).toLocaleString() : '?'}
              </span>
            </div>

            <div className="mt-5 flex items-center gap-2 font-mono text-xs text-slate-500 tabular-nums">
              <Clock className={cn('h-3.5 w-3.5', urgent ? 'text-rose-400' : 'text-slate-500')} />
              <span className={cn(urgent && 'font-bold text-rose-400')}>
                {timeRemainingSec.toFixed(1)}s remaining
              </span>
            </div>
          </div>

          {/* Optional On-Screen Touch Keypad (with Flip Keypad support) */}
          {profile.touchKeypad && (
            <div className="border-t border-slate-800 bg-[#080d16] p-4">
              <div className="mx-auto grid max-w-sm grid-cols-3 gap-2">
                {keypadRows.flat().map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleDigitAction(digit)}
                    className="rounded-xl border border-slate-800 bg-[#0c121e] py-3.5 font-mono text-xl font-bold text-slate-100 transition-colors hover:border-sky-500/50 hover:bg-slate-800 active:scale-95 cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleDigitAction('Clear')}
                  className="rounded-xl border border-slate-800 bg-slate-900/90 py-3.5 font-mono text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-100 active:scale-95 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleDigitAction('0')}
                  className="rounded-xl border border-slate-800 bg-[#0c121e] py-3.5 font-mono text-xl font-bold text-slate-100 hover:border-sky-500/50 hover:bg-slate-800 active:scale-95 cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => handleDigitAction('Backspace')}
                  className="rounded-xl border border-slate-800 bg-slate-900/90 py-3.5 font-mono text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-100 active:scale-95 cursor-pointer"
                >
                  ⌫ Del
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Shortcut Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-mono text-[11px] text-slate-500">
          <span>
            <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
              0–9
            </kbd>{' '}
            Auto-Submit
          </span>
          <span>
            <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
              Space
            </kbd>{' '}
            Clear
          </span>
          <span>
            <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
              Backspace
            </kbd>{' '}
            Delete
          </span>
          <span>
            <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
              Esc
            </kbd>{' '}
            or Click Problem → Tip
          </span>
        </div>
      </div>
    );
  }

  // --- POST-ROUND SUMMARY VIEW ---
  if (view === 'summary' && lastSummary) {
    const hasSolved = lastSummary.solvedCount > 0;
    const isAborted = lastSummary.status === 'aborted' || lastSummary.status === 'timeout';

    const outcomeHeader = {
      advanced: {
        title: `${lastSummary.comboTierAchieved ?? 'Basic'} Combo — ${lastSummary.speedAdjective} Speed`,
        subtitle: `All ${lastSummary.solvedCount} questions cleared cleanly. Next round scales to ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'emerald' as const,
      },
      warming: {
        title: `Warm-Up Climbing — ${lastSummary.speedAdjective} Speed`,
        subtitle: `Pushing warm_level back toward established peak. Next round: ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'sky' as const,
      },
      hold: {
        title: `${lastSummary.comboTierAchieved ?? 'Round'} Completed — Building Speed`,
        subtitle: `Solved all ${lastSummary.solvedCount} questions (${Math.round(lastSummary.roundPercentile * 100)}th pct < ${Math.round(lastSummary.masteryThreshold * 100)}th target). Holding level with fresh variations.`,
        tone: 'amber' as const,
      },
      aborted: {
        title: hasSolved
          ? `${lastSummary.comboTierAchieved ? `${lastSummary.comboTierAchieved} Combo (${lastSummary.solvedCount} Qs)` : `${lastSummary.solvedCount} Question${lastSummary.solvedCount > 1 ? 's' : ''} Accepted`} · Tip Revealed`
          : 'Mental Math Tip Revealed',
        subtitle: hasSolved
          ? `Credit kept for ${lastSummary.solvedCount} solved question${lastSummary.solvedCount > 1 ? 's' : ''} (+${lastSummary.workloadGained.toFixed(1)}s workload). Review the tip below; next round starts at 3 Qs.`
          : 'No level penalty. Study the mental math breakdown below and press Enter for a fresh 3-question round.',
        tone: 'rose' as const,
      },
      timeout: {
        title: hasSolved
          ? `${lastSummary.solvedCount} Question${lastSummary.solvedCount > 1 ? 's' : ''} Accepted · Time Expired`
          : 'Time Expired — Mental Math Tip Revealed',
        subtitle: hasSolved
          ? `Credit kept for ${lastSummary.solvedCount} solved question${lastSummary.solvedCount > 1 ? 's' : ''}. Review the steps below; next round resets to 3 Qs.`
          : 'No level penalty. Review the steps below and press Enter to restart.',
        tone: 'rose' as const,
      },
    }[lastSummary.status];

    return (
      <div className="space-y-6">
        {/* Newly Unlocked Skill Banner */}
        {lastSummary.newlyUnlockedSkills.length > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-3.5">
            <div className="flex items-center gap-3">
              <Unlock className="h-5 w-5 text-emerald-400" />
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-300">
                  New Skill Track Unlocked
                </div>
                <div className="text-xs text-slate-300">
                  {lastSummary.newlyUnlockedSkills.map((s) => SKILL_META[s].label).join(', ')} added
                  to your adaptive lookahead queue!
                </div>
              </div>
            </div>
            <Badge tone="emerald">Level 4 Milestone</Badge>
          </div>
        )}

        {/* Mental Math Tip Card (shown prominently first whenever user pressed Esc / clicked problem / timed out) */}
        {lastSummary.abortedAttempt && (
          <Panel accent="amber" className="bg-amber-950/10">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
                    Mental Math Tip · {lastSummary.abortedAttempt.problem.tip.headline}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {SKILL_META[lastSummary.abortedAttempt.problem.skill].label} · Lv.
                    {Math.floor(lastSummary.abortedAttempt.problem.estimatedLevel)} · Ref α ={' '}
                    {lastSummary.abortedAttempt.problem.alpha.toFixed(2)}s
                  </p>
                </div>
              </div>
              <Badge tone="rose">
                {lastSummary.abortedAttempt.outcome === 'timeout' ? 'Timed Out' : 'Aborted (Esc)'}
              </Badge>
            </div>

            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-4 rounded-xl border border-slate-800 bg-[#06090f] px-5 py-4">
              <div className="font-mono text-3xl font-black text-slate-100">
                {lastSummary.abortedAttempt.problem.eq}
              </div>
              <div className="flex items-baseline gap-2 font-mono">
                <span className="text-xs uppercase tracking-widest text-slate-500">Answer</span>
                <span className="text-3xl font-black text-emerald-400">
                  = {lastSummary.abortedAttempt.problem.answer.toLocaleString()}
                </span>
              </div>
            </div>

            <ol className="space-y-2 mb-4">
              {lastSummary.abortedAttempt.problem.tip.steps.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 rounded-lg border border-slate-800/80 bg-[#0c121e] px-4 py-2.5 text-xs text-slate-200"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 font-mono text-[10px] font-bold text-amber-300">
                    {idx + 1}
                  </span>
                  <span className="font-mono leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>

            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-2.5 text-xs text-emerald-200/90">
              <span className="font-semibold text-emerald-400">Lock it in: </span>
              {lastSummary.abortedAttempt.problem.tip.takeaway}
            </div>
          </Panel>
        )}

        {/* Combo & Speed Percentile Dial Card */}
        <Panel accent={outcomeHeader.tone}>
          <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
            <div className="flex-1 space-y-2 text-center md:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <Badge tone={outcomeHeader.tone}>Round #{lastSummary.roundNumber}</Badge>
                {lastSummary.comboTierAchieved && (
                  <Badge tone={comboTierBadgeTone(lastSummary.comboTierAchieved)}>
                    {lastSummary.comboTierAchieved} Combo · {lastSummary.solvedCount} Qs
                  </Badge>
                )}
                <Badge tone="neutral">+{lastSummary.workloadGained.toFixed(1)}s Workload</Badge>
                <Badge tone="sky">Today: {todayProgressPct}% of {profile.dailyGoalSec}s Goal</Badge>
              </div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-50 sm:text-2xl">
                {outcomeHeader.title}
              </h2>
              <p className="text-xs text-slate-400">{outcomeHeader.subtitle}</p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3 md:justify-start">
                <Button variant="primary" size="lg" onClick={startRound}>
                  <Play className="h-4 w-4 fill-current" />
                  Next: {lastSummary.nextComboLength} Questions
                  <kbd className="ml-1 rounded bg-sky-700/80 px-1.5 py-0.5 font-mono text-[10px]">
                    ↵
                  </kbd>
                </Button>
                <Button variant="secondary" size="lg" onClick={() => setView('dashboard')}>
                  Overview &amp; Telemetry
                </Button>
              </div>
            </div>

            <PercentileDial
              percentile={lastSummary.roundPercentile}
              threshold={lastSummary.masteryThreshold}
              adjective={lastSummary.speedAdjective}
              hasSolved={hasSolved && (!isAborted || lastSummary.roundPercentile > 0)}
            />
          </div>
        </Panel>

        {/* Per-Skill Level & Warm-Up Progress (all 5 tracks) */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {ALL_SKILLS.map((skill) => {
            const sk = profile.skills[skill];
            const delta = lastSummary.skillDeltas[skill];
            const meta = SKILL_META[skill];
            const warmPct = sk.level > 0 ? Math.min(100, (sk.warmLevel / sk.level) * 100) : 100;
            const isWarming = sk.warmLevel < sk.level - 0.15;
            const displayLvl = isWarming ? Math.floor(sk.warmLevel) : Math.floor(sk.level);

            return (
              <div
                key={skill}
                className={cn(
                  'rounded-xl border bg-[#0c121e] p-4',
                  sk.unlocked && sk.enabled
                    ? 'border-slate-800/90'
                    : 'border-slate-800/40 opacity-45'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className={cn('font-mono text-xs font-bold', meta.accent)}>
                    {meta.symbol} {meta.label}
                  </span>
                  {delta.sessionGain > 0 ? (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-bold text-emerald-400">
                      <ArrowUp className="h-3 w-3" />
                      {delta.sessionGain}
                    </span>
                  ) : delta.warmDelta > 0 ? (
                    <span className="font-mono text-[10px] font-bold text-sky-400">
                      +{delta.warmDelta.toFixed(1)}
                    </span>
                  ) : !sk.unlocked ? (
                    <Lock className="h-3 w-3 text-slate-600" />
                  ) : null}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-black text-slate-100 tabular-nums">
                    Lv.{displayLvl}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    ({sk.level.toFixed(1)})
                  </span>
                </div>
                <div className="mt-2.5">
                  <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-500">
                    <span>{isWarming ? 'Warming' : 'Peak'}</span>
                    <span>
                      {sk.warmLevel.toFixed(1)} / {sk.level.toFixed(1)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        isWarming ? 'bg-amber-400' : meta.barClass
                      )}
                      style={{ width: `${warmPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Per-Question Split Telemetry */}
        <Panel>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
              <Gauge className="h-4 w-4 text-sky-400" />
              Round Split Telemetry
            </h3>
            <span className="font-mono text-[10px] text-slate-500">
              Click any question to view its mental math tip
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Question</th>
                  <th className="py-2 pr-3">Lv</th>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Ref (α)</th>
                  <th className="py-2 pr-3">Speed</th>
                  <th className="py-2 text-right">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {lastSummary.attempts.map((att, idx) => {
                  const pct = Math.round(att.percentile * 100);
                  const expanded = expandedAttemptIdx === idx;
                  return (
                    <tr
                      key={`${att.problem.id}-${idx}`}
                      onClick={() => setExpandedAttemptIdx(expanded ? null : idx)}
                      className="cursor-pointer transition-colors hover:bg-slate-900/60"
                    >
                      <td className="py-2.5 pr-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2 font-mono font-bold text-slate-100">
                          <span>{att.problem.eq}</span>
                          <span className="text-slate-500">=</span>
                          <span className="text-emerald-400">
                            {att.problem.answer.toLocaleString()}
                          </span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-600" />
                          )}
                        </div>
                        {expanded && (
                          <div className="mt-2 space-y-1 rounded-lg border border-slate-800 bg-[#06090f] p-3 font-mono text-[11px] font-normal text-slate-300">
                            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-400">
                              {att.problem.tip.headline}
                            </div>
                            {att.problem.tip.steps.map((s, si) => (
                              <div key={si}>
                                <span className="text-sky-400">{si + 1}.</span> {s}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-400">
                        {Math.floor(att.problem.estimatedLevel)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-200 tabular-nums">
                        {att.timeSec.toFixed(2)}s
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-500 tabular-nums">
                        {att.problem.alpha.toFixed(2)}s
                      </td>
                      <td className="py-2.5 pr-3">
                        {att.outcome === 'solved' ? (
                          <Badge
                            tone={
                              att.percentile >= lastSummary.masteryThreshold
                                ? 'emerald'
                                : 'amber'
                            }
                          >
                            {pct}th
                          </Badge>
                        ) : (
                          <Badge tone="rose">{att.outcome}</Badge>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          {att.problem.tags.slice(0, 2).map((t) => (
                            <span
                              key={t}
                              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                            >
                              {TAG_LABELS[t]}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    );
  }

  // --- DASHBOARD VIEW ---
  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile
          label="Skill Level"
          value={Math.floor(overallLevel)}
          sublabel={`${overallLevel.toFixed(1)} avg · 5 skills`}
          tone="sky"
        />
        <MetricTile
          label="Progress Today"
          value={`${todayProgressPct}%`}
          sublabel={`${todayStats.workload}s / ${profile.dailyGoalSec}s goal`}
          tone={todayProgressPct >= 100 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="Next Combo"
          value={`${profile.combos.next} Qs`}
          sublabel={`${comboTier} · ${profile.combos.streak} streak`}
          tone={comboTier === 'Ultra' ? 'violet' : comboTier === 'Hyper' ? 'amber' : 'emerald'}
        />
        <MetricTile
          label="Warm-Up"
          value={`${Math.round(warmRatio * 100)}%`}
          sublabel={warmRatio >= 0.995 ? 'AT PEAK' : 'WARMING UP'}
          tone={warmRatio >= 0.995 ? 'emerald' : 'amber'}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Launchpad + 5 Skill Tracks + Tune */}
        <div className="space-y-5 lg:col-span-5">
          <Panel accent="sky" className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Brain className="h-4 w-4 text-sky-400" />
                  <h2 className="text-sm font-bold tracking-wide text-slate-100">
                    Adaptive Progression Engine
                  </h2>
                  <Badge
                    tone={
                      cloudStatus === 'synced'
                        ? 'emerald'
                        : cloudStatus === 'syncing'
                          ? 'sky'
                          : 'amber'
                    }
                  >
                    {cloudStatus === 'synced'
                      ? 'Cloud Synced'
                      : cloudStatus === 'syncing'
                        ? 'Syncing'
                        : cloudStatus === 'queued'
                          ? 'Queued Offline'
                          : 'Local Storage'}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  5-track MathTrainer.ai logic: frozen cognitive-load model (
                  <span className="font-mono text-slate-300">β = 3.55</span>), 35-item lookahead
                  queue, auto-unlocking tracks, and instant <kbd className="rounded bg-slate-800 px-1 text-[10px]">Esc</kbd> mental-math tips.
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCalibrateLevel(Math.max(1, Math.floor(overallLevel)));
                  setShowCalibrate((v) => !v);
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tune
              </Button>
            </div>

            {/* Calibration, Keypad & Speed Target Drawer */}
            {showCalibrate && (
              <div className="space-y-4 rounded-xl border border-slate-800 bg-[#06090f] p-4">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      Mastery Speed Target
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      Weights w stay frozen
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(SPEED_PRESETS) as SpeedTargetPreset[]).map((key) => {
                      const active = profile.speedPreset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => updateSettings({ speedPreset: key })}
                          className={cn(
                            'rounded-lg border px-2 py-2 text-center font-mono text-[10px] font-bold transition-colors cursor-pointer',
                            active
                              ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                              : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:border-slate-700'
                          )}
                        >
                          {SPEED_PRESETS[key].label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {SPEED_PRESETS[profile.speedPreset].description}
                  </p>
                </div>

                {/* Daily Workload Goal & Keypad Options */}
                <div className="grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => updateSettings({ touchKeypad: !profile.touchKeypad })}
                    className={cn(
                      'flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer',
                      profile.touchKeypad
                        ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400'
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <Keyboard className="h-3.5 w-3.5" />
                      Touch Keypad
                    </span>
                    <span className="font-mono text-[10px]">
                      {profile.touchKeypad ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ flipKeypad: !profile.flipKeypad })}
                    disabled={!profile.touchKeypad}
                    className={cn(
                      'flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-40',
                      profile.flipKeypad && profile.touchKeypad
                        ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400'
                    )}
                  >
                    <span>Flip Keypad</span>
                    <span className="font-mono text-[10px]">
                      {profile.flipKeypad ? '7-8-9' : '1-2-3'}
                    </span>
                  </button>
                </div>

                <div className="border-t border-slate-800/80 pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      Daily Workload Goal
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {profile.dailyGoalSec}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={600}
                    step={20}
                    value={profile.dailyGoalSec}
                    onChange={(e) => updateSettings({ dailyGoalSec: Number(e.target.value) })}
                    className="terminal-range w-full"
                  />
                </div>

                <div className="border-t border-slate-800/80 pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      Baseline Level Calibration (Unlocks All 5)
                    </span>
                    <span className="font-mono text-xs font-bold text-sky-400">
                      Lv. {calibrateLevel}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={90}
                    value={calibrateLevel}
                    onChange={(e) => setCalibrateLevel(Number(e.target.value))}
                    className="terminal-range w-full"
                  />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <Button variant="secondary" size="sm" onClick={handleApplyCalibration}>
                      <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                      Set All to Lv.{calibrateLevel}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={handleResetProfile}>
                      <RotateCcw className="h-3.5 w-3.5 text-rose-400" />
                      Reset All
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* 5 Skill Tracks */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Skill Tracks &amp; Warm-Up
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {SPEED_PRESETS[profile.speedPreset].label}
                </span>
              </div>

              {ALL_SKILLS.map((skill, idx) => {
                const sk = profile.skills[skill];
                const meta = SKILL_META[skill];
                const warmPct = sk.level > 0 ? Math.min(100, (sk.warmLevel / sk.level) * 100) : 100;
                const isWarming = sk.warmLevel < sk.level - 0.15;
                const sessionGain = Math.floor(sk.level) - Math.floor(sk.sessionInitial);
                const prevSkillLabel = idx > 0 ? SKILL_META[ALL_SKILLS[idx - 1]].short : null;

                return (
                  <div
                    key={skill}
                    className={cn(
                      'rounded-xl border p-3 transition-all',
                      sk.unlocked && sk.enabled
                        ? 'border-slate-800/90 bg-slate-950/60'
                        : 'border-slate-800/40 bg-slate-950/30 opacity-60'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2.5 select-none">
                        <input
                          type="checkbox"
                          checked={sk.unlocked && sk.enabled}
                          onChange={() => toggleSkill(skill)}
                          className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                        />
                        <span className={cn('font-mono text-sm font-black w-5 text-center', meta.accent)}>
                          {meta.symbol}
                        </span>
                        <span className="text-xs font-semibold text-slate-200">{meta.label}</span>
                      </label>

                      <div className="flex items-center gap-2">
                        {!sk.unlocked ? (
                          <button
                            type="button"
                            onClick={() => toggleSkill(skill)}
                            className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[9px] text-slate-400 hover:border-sky-500/40 hover:text-sky-300 cursor-pointer"
                            title="Unlocks automatically at Lv.4 in previous track, or click to unlock now"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            {prevSkillLabel} Lv.4 · Unlock
                          </button>
                        ) : (
                          <>
                            {isWarming && sk.enabled && (
                              <span className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-amber-400">
                                Warm-Up
                              </span>
                            )}
                            {!isWarming && sessionGain > 0 && (
                              <span className="inline-flex items-center font-mono text-[10px] font-bold text-emerald-400">
                                ↑{sessionGain}
                              </span>
                            )}
                            <span className="font-mono text-sm font-black text-slate-100 tabular-nums">
                              Lv.{Math.floor(isWarming ? sk.warmLevel : sk.level)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {sk.unlocked && (
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all duration-300',
                              isWarming ? 'bg-amber-400' : meta.barClass
                            )}
                            style={{ width: `${warmPct}%` }}
                          />
                        </div>
                        <span className="w-24 text-right font-mono text-[10px] text-slate-500 tabular-nums">
                          {sk.warmLevel.toFixed(1)} / {sk.level.toFixed(1)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Lookahead Queue Preview */}
            <div className="rounded-xl border border-slate-800/80 bg-[#06090f] px-4 py-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  <Target className="h-3 w-3 text-sky-400" />
                  Lookahead Queue ({lookaheadQueue.length} Ranked)
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Next {upcomingSlice.length} Qs · Σα ={' '}
                  {upcomingSlice.reduce((a, q) => a + q.alpha, 0).toFixed(1)}s
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {queuedTagPreview.map((label) => (
                  <span
                    key={label}
                    className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] text-slate-400"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              onClick={startRound}
              className="w-full py-3.5 text-sm uppercase tracking-[0.14em]"
            >
              <Zap className="h-4 w-4 fill-current" />
              Start {profile.combos.next} Questions ({comboTier})
              <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="text-center font-mono text-[10px] text-slate-500">
              Press{' '}
              <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
                Enter
              </kbd>{' '}
              to launch ·{' '}
              <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
                Esc
              </kbd>{' '}
              mid-round for step-by-step tip
            </p>
          </Panel>
        </div>

        {/* Right Column: Workload Window Stats + Level History + Weakness Targeting */}
        <div className="space-y-6 lg:col-span-7">
          {/* Mental Workload & Volume Window Card (All / Month / Week / Today) */}
          <Panel className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-6">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
                  Questions Answered
                </div>
                <div className="mt-1 font-mono text-2xl font-black text-slate-100 tabular-nums">
                  {windowStats.questions.toLocaleString()}
                </div>
              </div>
              <div className="h-9 w-px bg-slate-800" />
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
                  Mental Workload
                </div>
                <div className="mt-1 font-mono text-2xl font-black text-violet-400 tabular-nums">
                  {formatWorkload(windowStats.workload)}
                </div>
              </div>
            </div>

            <div className="inline-flex self-start rounded-lg border border-slate-800 bg-[#06090f] p-1 sm:self-center">
              {(['all', 'month', 'week', 'today'] as StatWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setStatWindow(w)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer',
                    statWindow === w
                      ? 'bg-slate-800 text-sky-400'
                      : 'text-slate-500 hover:text-slate-300'
                  )}
                >
                  {w}
                </button>
              ))}
            </div>
          </Panel>

          {/* Level History Chart (Session vs All toggle) */}
          <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                  <TrendingUp className="h-4 w-4 text-sky-400" />
                  Level History
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Continuous skill progression across all 5 tracks
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center gap-2.5 font-mono text-[10px]">
                  <span className="text-slate-200">● Avg</span>
                  <span className="text-sky-400">+</span>
                  <span className="text-cyan-400">−</span>
                  <span className="text-violet-400">×</span>
                  <span className="text-emerald-400">÷</span>
                  <span className="text-amber-400">x²</span>
                </div>
                <div className="inline-flex rounded-lg border border-slate-800 bg-[#06090f] p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartScope('session')}
                    className={cn(
                      'rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase cursor-pointer',
                      chartScope === 'session'
                        ? 'bg-slate-800 text-sky-400'
                        : 'text-slate-500 hover:text-slate-300'
                    )}
                  >
                    Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartScope('all')}
                    className={cn(
                      'rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase cursor-pointer',
                      chartScope === 'all'
                        ? 'bg-slate-800 text-sky-400'
                        : 'text-slate-500 hover:text-slate-300'
                    )}
                  >
                    All
                  </button>
                </div>
              </div>
            </div>

            {historyChartData.length < 2 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 text-center">
                <Activity className="mb-2.5 h-7 w-7 text-slate-700" />
                <p className="text-xs font-semibold text-slate-400">
                  Complete 2+ rounds to chart your Level History
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-600">
                  Tracks overall Skill Level alongside +, −, ×, ÷, and Advanced
                </p>
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={historyChartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="round"
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: '#1e293b' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={['dataMin - 1', 'dataMax + 2']}
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#080d16',
                        borderColor: '#1e293b',
                        borderRadius: '0.75rem',
                        fontSize: '11px',
                        fontFamily: 'JetBrains Mono',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="overall"
                      name="Overall"
                      stroke="#f8fafc"
                      strokeWidth={2.5}
                      dot={{ r: 2.5 }}
                    />
                    <Line type="monotone" dataKey="add" name="Add" stroke="#38bdf8" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="sub" name="Sub" stroke="#22d3ee" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="mul" name="Mul" stroke="#a78bfa" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="div" name="Div" stroke="#10b981" strokeWidth={1.5} dot={false} />
                    <Line
                      type="monotone"
                      dataKey="advanced"
                      name="Advanced"
                      stroke="#f59e0b"
                      strokeWidth={1.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          {/* Personal Weakness Targeting */}
          <Panel>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                  <Target className="h-4 w-4 text-amber-400" />
                  Personal Weakness Targeting
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Tags ranked by decayed speed ratio (r = t / α) and abort rate
                </p>
              </div>
              <Badge tone="neutral">{Object.keys(profile.tagStats).length} Tags Tracked</Badge>
            </div>

            {topWeaknesses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-7 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-slate-700" />
                <p className="text-xs text-slate-400">
                  Play a round to populate personal cognitive weakness telemetry.
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-600">
                  The 35-item lookahead queue automatically upweights slow patterns &amp; aborted tags.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {topWeaknesses.map(({ tag, stat }) => {
                  const isSlow = stat.ratioEma >= 1.2 || stat.abortEma >= 0.2;
                  const isMild = !isSlow && stat.ratioEma >= 0.98;
                  const barWidth = Math.min(100, Math.round((stat.ratioEma / 2.0) * 100));
                  return (
                    <div
                      key={tag}
                      className="rounded-xl border border-slate-800/80 bg-[#06090f] px-4 py-2.5"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            {TAG_LABELS[tag]}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {stat.attempts}×
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span
                            className={cn(
                              'font-bold tabular-nums',
                              isSlow
                                ? 'text-rose-400'
                                : isMild
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            )}
                          >
                            {stat.ratioEma.toFixed(2)}× ref
                          </span>
                          {stat.abortEma > 0.05 && (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
                              {Math.round(stat.abortEma * 100)}% abort
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            isSlow ? 'bg-rose-500' : isMild ? 'bg-amber-400' : 'bg-emerald-500'
                          )}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
