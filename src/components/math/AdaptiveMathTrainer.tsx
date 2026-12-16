import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Info,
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

export type AdaptiveTrainerView = 'dashboard' | 'playing' | 'summary';
type StatWindow = 'all' | 'month' | 'week' | 'today';

interface AdaptiveMathTrainerProps {
  onViewChange?: (view: AdaptiveTrainerView) => void;
}

const SKILL_THEME: Record<
  SkillId,
  {
    textClass: string;
    barClass: string;
    stroke: string;
  }
> = {
  add: {
    textClass: 'text-[var(--tone-sky)]',
    barClass: 'bg-[var(--tone-sky)]',
    stroke: 'var(--tone-sky)',
  },
  sub: {
    textClass: 'text-[var(--accent)]',
    barClass: 'bg-[var(--accent)]',
    stroke: 'var(--accent)',
  },
  mul: {
    textClass: 'text-[var(--tone-violet)]',
    barClass: 'bg-[var(--tone-violet)]',
    stroke: 'var(--tone-violet)',
  },
  div: {
    textClass: 'text-[var(--tone-emerald)]',
    barClass: 'bg-[var(--tone-emerald)]',
    stroke: 'var(--tone-emerald)',
  },
  advanced: {
    textClass: 'text-[var(--tone-amber)]',
    barClass: 'bg-[var(--tone-amber)]',
    stroke: 'var(--tone-amber)',
  },
};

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

function useIsTouchOrCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(pointer: coarse), (max-width: 639px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(pointer: coarse), (max-width: 639px)');
    const update = () => setCompact(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return compact;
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
    ? 'var(--text-muted)'
    : pct >= threshPct
      ? 'var(--tone-emerald)'
      : pct >= threshPct - 15
        ? 'var(--tone-amber)'
        : 'var(--tone-sky)';

  const angleRad = ((threshPct / 100) * 360 - 90) * (Math.PI / 180);
  const mx = 56 + r * Math.cos(angleRad);
  const my = 56 + r * Math.sin(angleRad);

  return (
    <div className="relative flex flex-col items-center">
      <div className="relative h-32 w-32">
        <svg className="h-32 w-32" viewBox="0 0 112 112">
          <circle
            cx="56"
            cy="56"
            r={r}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="8"
          />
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
          <circle
            cx={mx}
            cy={my}
            r="3.5"
            fill="var(--text-primary)"
            stroke="var(--bg-canvas)"
            strokeWidth="2"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {!hasSolved ? '—' : `${pct}%`}
          </span>
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Speed
          </span>
        </div>
      </div>
      <span className="mt-1 font-mono text-xs font-medium text-[var(--text-secondary)]">
        {hasSolved ? `${adjective} speed` : `Target ≥ ${threshPct}th`}
      </span>
    </div>
  );
}

export function AdaptiveMathTrainer({ onViewChange }: AdaptiveMathTrainerProps) {
  const { user } = useAuth();
  const { isOnline } = useOffline();
  const userId = user?.id ?? null;
  const isTouchOrCompact = useIsTouchOrCompactViewport();

  const [profile, setProfile] = useState<AdaptiveProfileState>(() =>
    loadLocalAdaptiveProfile(userId)
  );
  const [cloudStatus, setCloudStatus] = useState<'local' | 'syncing' | 'synced' | 'queued'>(() =>
    userId ? (isOnline ? 'synced' : 'queued') : 'local'
  );
  const [view, setView] = useState<AdaptiveTrainerView>('dashboard');
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [showModelDetails, setShowModelDetails] = useState(false);
  const [keypadHiddenOnTouch, setKeypadHiddenOnTouch] = useState(false);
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
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);
  const [correctTransition, setCorrectTransition] = useState(false);
  const [timeRemainingFrac, setTimeRemainingFrac] = useState(1);
  const [timeRemainingSec, setTimeRemainingSec] = useState(15);
  const [roundWorkload, setRoundWorkload] = useState(0);

  // Post-round summary state
  const [lastSummary, setLastSummary] = useState<RoundOutcomeSummary | null>(null);
  const [expandedAttemptIdx, setExpandedAttemptIdx] = useState<number | null>(null);

  const attemptsRef = useRef<QuestionAttemptResult[]>([]);
  const answerInputRef = useRef<string>('');
  const activePointersRef = useRef<Map<number, string>>(new Map());
  const questionStartRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const activeQueueRef = useRef<AdaptiveProblem[]>([]);
  const currentIndexRef = useRef<number>(0);
  const profileRef = useRef<AdaptiveProfileState>(profile);
  const viewRef = useRef<AdaptiveTrainerView>(view);
  const finishedRoundRef = useRef<boolean>(false);
  const lockedCorrectRef = useRef<boolean>(false);
  const tunePanelRef = useRef<HTMLDivElement | null>(null);

  const syncPressedKeys = useCallback(() => {
    setPressedKeys(Array.from(new Set(activePointersRef.current.values())));
  }, []);

  const clearPressedKeys = useCallback(() => {
    if (activePointersRef.current.size > 0) {
      activePointersRef.current.clear();
      setPressedKeys([]);
    }
  }, []);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    viewRef.current = view;
    onViewChange?.(view);
  }, [onViewChange, view]);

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
      answerInputRef.current = '';
      clearPressedKeys();
      stopQuestionTimer();
      clearTransitionTimer();

      const { nextProfile, summary } = applyRoundOutcome(profileRef.current, finalAttempts);
      commitProfile(nextProfile);
      setAnswerInput('');
      setLastSummary(summary);
      setExpandedAttemptIdx(null);
      setLookaheadQueue(buildLookaheadQueue(nextProfile, LOOKAHEAD_QUEUE_SIZE));
      setView('summary');
    },
    [clearPressedKeys, clearTransitionTimer, commitProfile, stopQuestionTimer]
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
    answerInputRef.current = '';
    clearPressedKeys();
    activeQueueRef.current = roundSlice;
    currentIndexRef.current = 0;

    setComboGoal(goal);
    setActiveQueue(roundSlice);
    setCurrentIndex(0);
    setAnswerInput('');
    setRoundWorkload(0);
    setCorrectTransition(false);
    setKeypadHiddenOnTouch(false);
    setView('playing');

    if (roundSlice[0]) {
      beginQuestionClock(roundSlice[0]);
    }
  }, [beginQuestionClock, clearPressedKeys, lookaheadQueue]);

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
        answerInputRef.current = '';
        setAnswerInput('');
        return;
      }
      if (action === 'Backspace') {
        const next =
          answerInputRef.current.length <= 1 ? '' : answerInputRef.current.slice(0, -1);
        answerInputRef.current = next;
        setAnswerInput(next);
        return;
      }

      if (!/^[0-9]$/.test(action)) return;
      if (answerInputRef.current.length >= 12) return;

      const next = answerInputRef.current + action;
      answerInputRef.current = next;
      setAnswerInput(next);

      if (next === String(problem.answer)) {
        // Exact match! Lock input synchronously and snap to the next question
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
          }, 80);
        } else {
          clearTransitionTimer();
          transitionTimerRef.current = window.setTimeout(() => {
            if (finishedRoundRef.current) return;
            currentIndexRef.current = nextIdx;
            answerInputRef.current = '';
            setCurrentIndex(nextIdx);
            setAnswerInput('');
            setCorrectTransition(false);
            lockedCorrectRef.current = false;
            beginQuestionClock(activeQueueRef.current[nextIdx]);
          }, 65);
        }
      }
    },
    [abortCurrentQuestion, beginQuestionClock, clearTransitionTimer, finalizeRound, stopQuestionTimer]
  );

  // Release stuck multi-touch visual states if pointer ends outside a keypad button
  useEffect(() => {
    if (view !== 'playing') {
      clearPressedKeys();
      return;
    }
    const releasePointer = (e: PointerEvent) => {
      if (activePointersRef.current.delete(e.pointerId)) {
        syncPressedKeys();
      }
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    return () => {
      window.removeEventListener('pointerup', releasePointer);
      window.removeEventListener('pointercancel', releasePointer);
    };
  }, [clearPressedKeys, syncPressedKeys, view]);

  const handleKeypadPointerDown = useCallback(
    (key: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
      // Allow secondary fingers (e.isPrimary === false) for fast two-thumb rollover typing
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      activePointersRef.current.set(e.pointerId, key);
      syncPressedKeys();
      handleDigitAction(key);
    },
    [handleDigitAction, syncPressedKeys]
  );

  const handleKeypadPointerRelease = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (activePointersRef.current.delete(e.pointerId)) {
        syncPressedKeys();
      }
    },
    [syncPressedKeys]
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

  const updateSettings = (
    patch: Partial<Pick<AdaptiveProfileState, 'speedPreset' | 'touchKeypad' | 'flipKeypad' | 'dailyGoalSec'>>
  ) => {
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

  const syncBadgeLabel =
    cloudStatus === 'synced'
      ? 'Cloud Synced'
      : cloudStatus === 'syncing'
        ? 'Syncing'
        : cloudStatus === 'queued'
          ? 'Queued Offline'
          : 'Local Storage';

  const syncBadgeTone: 'emerald' | 'sky' | 'amber' =
    cloudStatus === 'synced' ? 'emerald' : cloudStatus === 'syncing' ? 'sky' : 'amber';

  // --- PLAYING VIEW ---
  if (view === 'playing' && activeProblem) {
    const urgent = timeRemainingFrac < 0.25;
    const warning = !urgent && timeRemainingFrac < 0.5;
    const timerBarColor = urgent
      ? 'bg-[var(--tone-rose)]'
      : warning
        ? 'bg-[var(--tone-amber)]'
        : 'bg-[var(--tone-sky)]';
    const comboProgressPct = (currentIndex / Math.max(1, comboGoal)) * 100;
    const showKeypad = profile.touchKeypad || (isTouchOrCompact && !keypadHiddenOnTouch);

    const handleToggleKeypadInPlay = () => {
      if (isTouchOrCompact && !profile.touchKeypad) {
        setKeypadHiddenOnTouch((prev) => !prev);
      } else {
        updateSettings({ touchKeypad: !profile.touchKeypad });
      }
    };

    return (
      <div className="mx-auto max-w-4xl py-1 sm:py-3">
        {/* Top Combo HUD */}
        <div className="mb-3 sm:mb-4 rounded-2xl glass-surface px-3.5 py-2.5 sm:px-5 sm:py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <Badge tone={comboTierBadgeTone(getComboTier(comboGoal))}>
                <Flame className="h-3 w-3" />
                {getComboTier(comboGoal)}
              </Badge>
              <span className="font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                {currentIndex + 1} / {comboGoal}
              </span>
              <div className="hidden sm:flex items-center gap-1">
                {activeQueue.map((q, idx) => (
                  <span
                    key={q.id}
                    className={cn(
                      'h-1.5 w-4 rounded-full transition-all',
                      idx < currentIndex
                        ? 'bg-[var(--tone-emerald)]'
                        : idx === currentIndex
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--border-strong)]'
                    )}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3.5">
              <div className="text-right">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">Target</div>
                <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {SKILL_META[activeProblem.skill].short} · Lv.{Math.floor(activeProblem.estimatedLevel)}
                  <span className="hidden sm:inline text-[var(--text-muted)] font-normal">
                    {' '}
                    (α {activeProblem.alpha.toFixed(1)}s)
                  </span>
                </div>
              </div>

              <div className="hidden sm:block h-6 w-px bg-[var(--border-subtle)]" />

              <div className="hidden sm:block text-right">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">Workload</div>
                <div className="font-mono text-xs font-semibold text-[var(--tone-emerald)] tabular-nums">
                  +{roundWorkload.toFixed(1)}s
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleKeypadInPlay}
                title={showKeypad ? 'Hide numeric keypad' : 'Show numeric keypad'}
                aria-label={showKeypad ? 'Hide numeric keypad' : 'Show numeric keypad'}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 min-h-[40px] text-xs font-medium transition-colors cursor-pointer',
                  showKeypad
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                    : 'glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Keypad</span>
              </button>

              <Button
                variant="ghost"
                size="sm"
                onClick={abortCurrentQuestion}
                className="min-h-[40px] px-2.5 sm:px-3"
              >
                <HelpCircle className="h-4 w-4" />
                <span className="sm:hidden">Tip</span>
                <span className="hidden sm:inline">Tip / Abort (Esc)</span>
              </Button>
            </div>
          </div>

          {/* Combo Completion Progress Bar */}
          <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
            <div
              className="h-full rounded-full bg-[var(--tone-emerald)] transition-all duration-300"
              style={{ width: `${comboProgressPct}%` }}
            />
          </div>
        </div>

        {/* Main Execution Canvas */}
        <div
          className={cn(
            'relative overflow-hidden rounded-2xl glass-elevated transition-colors duration-75',
            correctTransition &&
              'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)]',
            !correctTransition && urgent && 'border-[var(--tone-rose-border)]'
          )}
        >
          {/* Per-Question Countdown Bar (min 15s timeout floor) */}
          <div className="h-1.5 w-full bg-[var(--bg-inset)]">
            <div
              className={cn('h-full transition-[background-color] duration-200', timerBarColor)}
              style={{ width: `${Math.max(0, Math.min(100, timeRemainingFrac * 100))}%` }}
            />
          </div>

          <div className="px-4 py-6 sm:px-10 sm:py-12 flex flex-col items-center text-center">
            <div className="mb-2 sm:mb-3 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              <Badge tone="neutral">{SKILL_META[activeProblem.skill].label}</Badge>
              {activeProblem.tags.slice(0, 2).map((tag) => (
                <span
                  key={tag}
                  className="hidden sm:inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                >
                  {TAG_LABELS[tag]}
                </span>
              ))}
            </div>

            {/* Clickable Problem (click = abort & show mental math tip, exact MathTrainer.ai behavior) */}
            <button
              type="button"
              onClick={abortCurrentQuestion}
              title="Tap or press Esc for step-by-step mental math tip"
              className="group my-2 sm:my-4 cursor-pointer rounded-2xl px-4 py-2 sm:px-6 sm:py-3 transition-colors hover:bg-[var(--bg-surface-hover)] focus:outline-none"
            >
              {activeProblem.stacked ? (
                <div className="inline-flex flex-col items-end font-mono text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-6xl tabular-nums">
                  <div>{activeProblem.stacked.top}</div>
                  <div className="border-b-2 border-[var(--border-strong)] pb-1.5 sm:pb-2">
                    <span className="mr-3 text-[var(--accent)]">{activeProblem.stacked.op}</span>
                    {activeProblem.stacked.bottom}
                  </div>
                </div>
              ) : (
                <div className="font-mono text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-7xl tabular-nums">
                  {activeProblem.eq}
                </div>
              )}
              <div className="mt-1.5 font-mono text-[10px] text-[var(--text-muted)] sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
                <span className="sm:hidden">Tap problem for step-by-step tip</span>
                <span className="hidden sm:inline">
                  Click or press Esc for step-by-step mental math tip
                </span>
              </div>
            </button>

            {/* Live Answer Display (No Dead Ends: exact digits auto-submit, comma formatted) */}
            <div className="mt-2 sm:mt-3 flex min-h-[3.75rem] sm:min-h-[4.75rem] w-full max-w-xs sm:max-w-sm items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-5 py-2.5 sm:px-6 sm:py-3">
              <span
                className={cn(
                  'font-mono text-3xl font-bold tracking-tight sm:text-5xl tabular-nums transition-colors',
                  correctTransition
                    ? 'text-[var(--tone-emerald)]'
                    : answerInput
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-muted)]'
                )}
              >
                {answerInput ? answerInput.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '?'}
              </span>
            </div>

            {!showKeypad && (
              <button
                type="button"
                onClick={handleToggleKeypadInPlay}
                className="mt-3 glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 min-h-[40px] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Keyboard className="h-3.5 w-3.5" />
                Open touch keypad
              </button>
            )}

            <div className="mt-3 sm:mt-4 flex items-center gap-2 font-mono text-xs text-[var(--text-muted)] tabular-nums">
              <Clock
                className={cn(
                  'h-3.5 w-3.5',
                  urgent ? 'text-[var(--tone-rose)]' : 'text-[var(--text-muted)]'
                )}
              />
              <span className={cn(urgent && 'font-semibold text-[var(--tone-rose)]')}>
                {timeRemainingSec.toFixed(1)}s remaining
              </span>
            </div>
          </div>

          {/* Frosted Numeric Keypad (Auto-shown on touch/small viewports or when enabled) */}
          {showKeypad && (
            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 sm:p-4 touch-none select-none">
              <div className="mx-auto grid max-w-sm grid-cols-3 gap-2 touch-none select-none">
                {keypadRows.flat().map((digit) => {
                  const pressed = pressedKeys.includes(digit);
                  return (
                    <button
                      key={digit}
                      type="button"
                      onPointerDown={handleKeypadPointerDown(digit)}
                      onPointerUp={handleKeypadPointerRelease}
                      onPointerCancel={handleKeypadPointerRelease}
                      onClick={(e) => {
                        if (e.detail === 0) handleDigitAction(digit);
                      }}
                      className={cn(
                        'glass-pill min-h-[48px] sm:min-h-[54px] rounded-2xl font-mono text-xl font-semibold transition-transform duration-75 hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] active:scale-95 touch-none select-none cursor-pointer',
                        pressed
                          ? 'scale-[0.94] bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'text-[var(--text-primary)]'
                      )}
                    >
                      {digit}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onPointerDown={handleKeypadPointerDown('Clear')}
                  onPointerUp={handleKeypadPointerRelease}
                  onPointerCancel={handleKeypadPointerRelease}
                  onClick={(e) => {
                    if (e.detail === 0) handleDigitAction('Clear');
                  }}
                  className={cn(
                    'glass-pill min-h-[48px] sm:min-h-[54px] rounded-2xl font-mono text-xs font-medium transition-transform duration-75 hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:scale-95 touch-none select-none cursor-pointer',
                    pressedKeys.includes('Clear')
                      ? 'scale-[0.94] bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  Clear
                </button>
                <button
                  type="button"
                  onPointerDown={handleKeypadPointerDown('0')}
                  onPointerUp={handleKeypadPointerRelease}
                  onPointerCancel={handleKeypadPointerRelease}
                  onClick={(e) => {
                    if (e.detail === 0) handleDigitAction('0');
                  }}
                  className={cn(
                    'glass-pill min-h-[48px] sm:min-h-[54px] rounded-2xl font-mono text-xl font-semibold transition-transform duration-75 hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] active:scale-95 touch-none select-none cursor-pointer',
                    pressedKeys.includes('0')
                      ? 'scale-[0.94] bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                      : 'text-[var(--text-primary)]'
                  )}
                >
                  0
                </button>
                <button
                  type="button"
                  onPointerDown={handleKeypadPointerDown('Backspace')}
                  onPointerUp={handleKeypadPointerRelease}
                  onPointerCancel={handleKeypadPointerRelease}
                  onClick={(e) => {
                    if (e.detail === 0) handleDigitAction('Backspace');
                  }}
                  className={cn(
                    'glass-pill min-h-[48px] sm:min-h-[54px] rounded-2xl font-mono text-xs font-medium transition-transform duration-75 hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:scale-95 touch-none select-none cursor-pointer',
                    pressedKeys.includes('Backspace')
                      ? 'scale-[0.94] bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  ⌫ Del
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Shortcut Bar */}
        <div className="mt-4 hidden sm:flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-mono text-xs text-[var(--text-muted)]">
          <span>
            <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
              0–9
            </kbd>{' '}
            Auto-submit
          </span>
          <span>
            <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
              Space
            </kbd>{' '}
            Clear
          </span>
          <span>
            <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
              Backspace
            </kbd>{' '}
            Delete
          </span>
          <span>
            <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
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
        title: `${lastSummary.comboTierAchieved ?? 'Basic'} combo — ${lastSummary.speedAdjective} speed`,
        subtitle: `All ${lastSummary.solvedCount} questions cleared cleanly. Next round scales to ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'emerald' as const,
      },
      warming: {
        title: `Warm-up climbing — ${lastSummary.speedAdjective} speed`,
        subtitle: `Pushing warm-up level back toward your established peak. Next round: ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'sky' as const,
      },
      hold: {
        title: `${lastSummary.comboTierAchieved ?? 'Round'} completed — building speed`,
        subtitle: `Solved all ${lastSummary.solvedCount} questions (${Math.round(lastSummary.roundPercentile * 100)}th pct vs ${Math.round(lastSummary.masteryThreshold * 100)}th target). Holding level with fresh variations.`,
        tone: 'amber' as const,
      },
      aborted: {
        title: hasSolved
          ? `${lastSummary.comboTierAchieved ? `${lastSummary.comboTierAchieved} combo (${lastSummary.solvedCount} Qs)` : `${lastSummary.solvedCount} question${lastSummary.solvedCount > 1 ? 's' : ''} accepted`} · Tip revealed`
          : 'Mental math tip revealed',
        subtitle: hasSolved
          ? `Credit kept for ${lastSummary.solvedCount} solved question${lastSummary.solvedCount > 1 ? 's' : ''} (+${lastSummary.workloadGained.toFixed(1)}s workload). Review the tip below; next round starts at 3 Qs.`
          : 'No level penalty. Study the mental math breakdown below and start a fresh 3-question round.',
        tone: 'rose' as const,
      },
      timeout: {
        title: hasSolved
          ? `${lastSummary.solvedCount} question${lastSummary.solvedCount > 1 ? 's' : ''} accepted · Time expired`
          : 'Time expired — mental math tip revealed',
        subtitle: hasSolved
          ? `Credit kept for ${lastSummary.solvedCount} solved question${lastSummary.solvedCount > 1 ? 's' : ''}. Review the steps below; next round resets to 3 Qs.`
          : 'No level penalty. Review the steps below to restart.',
        tone: 'rose' as const,
      },
    }[lastSummary.status];

    return (
      <div className="space-y-6">
        {/* Newly Unlocked Skill Banner */}
        {lastSummary.newlyUnlockedSkills.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <Unlock className="h-5 w-5 text-[var(--tone-emerald)] shrink-0" />
              <div>
                <div className="text-xs font-semibold text-[var(--tone-emerald)]">
                  New skill track unlocked
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {lastSummary.newlyUnlockedSkills.map((s) => SKILL_META[s].label).join(', ')} added
                  to your adaptive lookahead queue!
                </div>
              </div>
            </div>
            <Badge tone="emerald">Level 4 milestone</Badge>
          </div>
        )}

        {/* Mental Math Tip Card (shown prominently first whenever user pressed Esc / clicked problem / timed out) */}
        {lastSummary.abortedAttempt && (
          <Panel accent="amber">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber)]">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--tone-amber)]">
                    Mental math tip · {lastSummary.abortedAttempt.problem.tip.headline}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {SKILL_META[lastSummary.abortedAttempt.problem.skill].label} · Lv.
                    {Math.floor(lastSummary.abortedAttempt.problem.estimatedLevel)} · Ref α ={' '}
                    {lastSummary.abortedAttempt.problem.alpha.toFixed(2)}s
                  </p>
                </div>
              </div>
              <Badge tone="rose">
                {lastSummary.abortedAttempt.outcome === 'timeout' ? 'Timed out' : 'Revealed'}
              </Badge>
            </div>

            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-5 py-4">
              <div className="font-mono text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                {lastSummary.abortedAttempt.problem.eq}
              </div>
              <div className="flex items-baseline gap-2 font-mono">
                <span className="text-xs text-[var(--text-muted)]">Answer</span>
                <span className="text-2xl sm:text-3xl font-bold text-[var(--tone-emerald)]">
                  = {lastSummary.abortedAttempt.problem.answer.toLocaleString()}
                </span>
              </div>
            </div>

            <ol className="space-y-2 mb-4">
              {lastSummary.abortedAttempt.problem.tip.steps.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--tone-amber-soft)] font-mono text-[11px] font-semibold text-[var(--tone-amber)]">
                    {idx + 1}
                  </span>
                  <span className="font-mono leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>

            <div className="rounded-xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]">
              <span className="font-semibold text-[var(--tone-emerald)]">Key takeaway: </span>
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
                    {lastSummary.comboTierAchieved} · {lastSummary.solvedCount} Qs
                  </Badge>
                )}
                <Badge tone="neutral">+{lastSummary.workloadGained.toFixed(1)}s workload</Badge>
                <Badge tone="sky">
                  Today: {todayProgressPct}% of {profile.dailyGoalSec}s
                </Badge>
              </div>
              <h2 className="font-editorial text-2xl font-medium tracking-tight text-[var(--text-primary)] sm:text-3xl">
                {outcomeHeader.title}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {outcomeHeader.subtitle}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3 md:justify-start">
                <Button variant="primary" size="lg" onClick={startRound} className="min-h-[48px]">
                  <Play className="h-4 w-4 fill-current" />
                  Next: {lastSummary.nextComboLength} questions
                  <kbd className="hidden sm:inline ml-1 rounded bg-black/20 px-1.5 py-0.5 font-mono text-[10px]">
                    ↵
                  </kbd>
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setView('dashboard')}
                  className="min-h-[48px]"
                >
                  Overview &amp; telemetry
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
            const skTheme = SKILL_THEME[skill];
            const warmPct = sk.level > 0 ? Math.min(100, (sk.warmLevel / sk.level) * 100) : 100;
            const isWarming = sk.warmLevel < sk.level - 0.15;
            const displayLvl = isWarming ? Math.floor(sk.warmLevel) : Math.floor(sk.level);

            return (
              <div
                key={skill}
                className={cn(
                  'glass-surface rounded-2xl p-4',
                  (!sk.unlocked || !sk.enabled) && 'opacity-50'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={cn('font-mono text-xs font-semibold', skTheme.textClass)}>
                    {meta.symbol} {meta.label}
                  </span>
                  {delta.sessionGain > 0 ? (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold text-[var(--tone-emerald)]">
                      <ArrowUp className="h-3 w-3" />
                      {delta.sessionGain}
                    </span>
                  ) : delta.warmDelta > 0 ? (
                    <span className="font-mono text-[11px] font-semibold text-[var(--tone-sky)]">
                      +{delta.warmDelta.toFixed(1)}
                    </span>
                  ) : !sk.unlocked ? (
                    <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  ) : null}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    Lv.{displayLvl}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    ({sk.level.toFixed(1)})
                  </span>
                </div>
                <div className="mt-2.5">
                  <div className="mb-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                    <span>{isWarming ? 'Warming' : 'Peak'}</span>
                    <span>
                      {sk.warmLevel.toFixed(1)} / {sk.level.toFixed(1)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        isWarming ? 'bg-[var(--tone-amber)]' : skTheme.barClass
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
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Gauge className="h-4 w-4 text-[var(--accent)]" />
              Round split telemetry
            </h3>
            <span className="text-xs text-[var(--text-muted)]">
              Tap any question to inspect its mental math tip
            </span>
          </div>

          {/* Mobile Expandable Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {lastSummary.attempts.map((att, idx) => {
              const pct = Math.round(att.percentile * 100);
              const expanded = expandedAttemptIdx === idx;
              return (
                <div
                  key={`${att.problem.id}-${idx}`}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedAttemptIdx(expanded ? null : idx)}
                    className="w-full min-h-[56px] px-3.5 py-3 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-mono text-sm font-semibold text-[var(--text-primary)]">
                        <span className="text-xs text-[var(--text-muted)]">#{idx + 1}</span>
                        <span className="truncate">{att.problem.eq}</span>
                        <span className="text-[var(--text-muted)]">=</span>
                        <span className="text-[var(--tone-emerald)]">
                          {att.problem.answer.toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                        <span>Lv.{Math.floor(att.problem.estimatedLevel)}</span>
                        <span>·</span>
                        <span className="text-[var(--text-secondary)]">
                          {att.timeSec.toFixed(2)}s
                        </span>
                        <span>(α {att.problem.alpha.toFixed(2)}s)</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {att.outcome === 'solved' ? (
                        <Badge
                          tone={
                            att.percentile >= lastSummary.masteryThreshold ? 'emerald' : 'amber'
                          }
                        >
                          {pct}th
                        </Badge>
                      ) : (
                        <Badge tone="rose">{att.outcome}</Badge>
                      )}
                      {expanded ? (
                        <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                      )}
                    </div>
                  </button>

                  {expanded && (
                    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3 space-y-2">
                      <div className="text-xs font-semibold text-[var(--tone-amber)]">
                        {att.problem.tip.headline}
                      </div>
                      <div className="space-y-1 font-mono text-xs text-[var(--text-secondary)]">
                        {att.problem.tip.steps.map((s, si) => (
                          <div key={si}>
                            <span className="text-[var(--accent)]">{si + 1}.</span> {s}
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {att.problem.tags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                          >
                            {TAG_LABELS[t]}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] font-mono text-[11px] font-medium text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3">#</th>
                  <th className="py-2.5 pr-3">Question</th>
                  <th className="py-2.5 pr-3">Lv</th>
                  <th className="py-2.5 pr-3">Time</th>
                  <th className="py-2.5 pr-3">Ref (α)</th>
                  <th className="py-2.5 pr-3">Speed</th>
                  <th className="py-2.5 text-right">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {lastSummary.attempts.map((att, idx) => {
                  const pct = Math.round(att.percentile * 100);
                  const expanded = expandedAttemptIdx === idx;
                  return (
                    <Fragment key={`${att.problem.id}-${idx}`}>
                      <tr
                        onClick={() => setExpandedAttemptIdx(expanded ? null : idx)}
                        className="cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                      >
                        <td className="py-3 pr-3 font-mono text-[var(--text-muted)]">{idx + 1}</td>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2 font-mono font-semibold text-[var(--text-primary)]">
                            <span>{att.problem.eq}</span>
                            <span className="text-[var(--text-muted)]">=</span>
                            <span className="text-[var(--tone-emerald)]">
                              {att.problem.answer.toLocaleString()}
                            </span>
                            {expanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[var(--text-secondary)]">
                          {Math.floor(att.problem.estimatedLevel)}
                        </td>
                        <td className="py-3 pr-3 font-mono text-[var(--text-primary)] tabular-nums">
                          {att.timeSec.toFixed(2)}s
                        </td>
                        <td className="py-3 pr-3 font-mono text-[var(--text-muted)] tabular-nums">
                          {att.problem.alpha.toFixed(2)}s
                        </td>
                        <td className="py-3 pr-3">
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
                        <td className="py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {att.problem.tags.slice(0, 2).map((t) => (
                              <span
                                key={t}
                                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                              >
                                {TAG_LABELS[t]}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td colSpan={7} className="pb-3 pt-1">
                            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3.5 font-mono text-xs text-[var(--text-secondary)]">
                              <div className="text-[11px] font-semibold text-[var(--tone-amber)]">
                                {att.problem.tip.headline}
                              </div>
                              {att.problem.tip.steps.map((s, si) => (
                                <div key={si}>
                                  <span className="text-[var(--accent)]">{si + 1}.</span> {s}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
      {/* Hoisted Mobile Launchpad (< lg) so users can start training above the fold */}
      <Panel accent="accent" className="lg:hidden space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)]">
                Adaptive Trainer
              </h2>
              <Badge tone={syncBadgeTone}>{syncBadgeLabel}</Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Lv.{Math.floor(overallLevel)} overall · {comboTier} ({profile.combos.next} Qs) ·{' '}
              {todayProgressPct}% today
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setCalibrateLevel(Math.max(1, Math.floor(overallLevel)));
              setShowCalibrate(true);
              window.setTimeout(() => {
                tunePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 40);
            }}
            className="min-h-[40px] shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Tune
          </Button>
        </div>

        <Button
          variant="primary"
          size="lg"
          onClick={startRound}
          className="w-full min-h-[48px] text-sm"
        >
          <Zap className="h-4 w-4 fill-current" />
          Start Round ({profile.combos.next} Questions · {comboTier})
          <ArrowRight className="h-4 w-4" />
        </Button>
      </Panel>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-4">
        <MetricTile
          label="Skill level"
          value={Math.floor(overallLevel)}
          sublabel={`${overallLevel.toFixed(1)} avg`}
          tone="sky"
        />
        <MetricTile
          label="Progress today"
          value={`${todayProgressPct}%`}
          sublabel={`${todayStats.workload}s / ${profile.dailyGoalSec}s`}
          tone={todayProgressPct >= 100 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="Next combo"
          value={`${profile.combos.next} Qs`}
          sublabel={`${comboTier} · ${profile.combos.streak} streak`}
          tone={comboTier === 'Ultra' ? 'violet' : comboTier === 'Hyper' ? 'amber' : 'emerald'}
        />
        <MetricTile
          label="Warm-up"
          value={`${Math.round(warmRatio * 100)}%`}
          sublabel={warmRatio >= 0.995 ? 'at peak' : 'warming'}
          tone={warmRatio >= 0.995 ? 'emerald' : 'amber'}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Launchpad + 5 Skill Tracks + Tune */}
        <div ref={tunePanelRef} className="space-y-5 lg:col-span-5">
          <Panel accent="accent" className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Brain className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                    Adaptive Trainer
                  </h2>
                  <Badge tone={syncBadgeTone}>{syncBadgeLabel}</Badge>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  5-track progression with a 35-item lookahead queue and instant step-by-step tips.
                </p>
                <button
                  type="button"
                  onClick={() => setShowModelDetails((v) => !v)}
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <Info className="h-3 w-3" />
                  {showModelDetails ? 'Hide model details' : 'How the adaptive engine works'}
                </button>
                {showModelDetails && (
                  <p className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    Uses a frozen cognitive-load model (<span className="font-mono">β = 3.55</span>),
                    log-logistic speed percentiles, automatic track unlocks at Lv.4, and{' '}
                    <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 font-mono text-[10px]">
                      Esc
                    </kbd>{' '}
                    / tap tips without level penalty.
                  </p>
                )}
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCalibrateLevel(Math.max(1, Math.floor(overallLevel)));
                  setShowCalibrate((v) => !v);
                }}
                className="min-h-[40px] shrink-0"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tune
              </Button>
            </div>

            {/* Calibration, Keypad & Speed Target Drawer */}
            {showCalibrate && (
              <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Mastery speed target
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      Weights stay frozen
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
                            'min-h-[44px] rounded-xl border px-2 py-2 text-center font-mono text-[11px] font-medium transition-colors cursor-pointer',
                            active
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          )}
                        >
                          {SPEED_PRESETS[key].label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    {SPEED_PRESETS[profile.speedPreset].description}
                  </p>
                </div>

                {/* Daily Workload Goal & Keypad Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    onClick={() => updateSettings({ touchKeypad: !profile.touchKeypad })}
                    className={cn(
                      'min-h-[44px] flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer transition-colors',
                      profile.touchKeypad
                        ? 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-soft)] text-[var(--tone-sky)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <Keyboard className="h-3.5 w-3.5" />
                      Touch keypad
                    </span>
                    <span className="font-mono text-[11px]">
                      {profile.touchKeypad ? 'On' : 'Auto'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ flipKeypad: !profile.flipKeypad })}
                    className={cn(
                      'min-h-[44px] flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer transition-colors',
                      profile.flipKeypad
                        ? 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-soft)] text-[var(--tone-sky)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    )}
                  >
                    <span>Keypad layout</span>
                    <span className="font-mono text-[11px]">
                      {profile.flipKeypad ? '7-8-9 top' : '1-2-3 top'}
                    </span>
                  </button>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Daily workload goal
                    </span>
                    <span className="font-mono text-xs font-semibold text-[var(--tone-amber)]">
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

                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Baseline calibration (unlocks all 5)
                    </span>
                    <span className="font-mono text-xs font-semibold text-[var(--tone-sky)]">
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
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleApplyCalibration}
                      className="min-h-[40px]"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                      Set all to Lv.{calibrateLevel}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleResetProfile}
                      className="min-h-[40px] text-[var(--tone-rose)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset all
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* 5 Skill Tracks */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Skill tracks &amp; warm-up
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {SPEED_PRESETS[profile.speedPreset].label}
                </span>
              </div>

              {ALL_SKILLS.map((skill, idx) => {
                const sk = profile.skills[skill];
                const meta = SKILL_META[skill];
                const skTheme = SKILL_THEME[skill];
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
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-inset)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] opacity-55'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 min-h-[32px]">
                      <label className="flex cursor-pointer items-center gap-2.5 select-none">
                        <input
                          type="checkbox"
                          checked={sk.unlocked && sk.enabled}
                          onChange={() => toggleSkill(skill)}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                        />
                        <span
                          className={cn(
                            'font-mono text-sm font-bold w-5 text-center',
                            skTheme.textClass
                          )}
                        >
                          {meta.symbol}
                        </span>
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          {meta.label}
                        </span>
                      </label>

                      <div className="flex items-center gap-2">
                        {!sk.unlocked ? (
                          <button
                            type="button"
                            onClick={() => toggleSkill(skill)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 min-h-[32px] font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                            title="Unlocks automatically at Lv.4 in previous track, or click to unlock now"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            {prevSkillLabel} Lv.4 · Unlock
                          </button>
                        ) : (
                          <>
                            {isWarming && sk.enabled && (
                              <span className="rounded-md bg-[var(--tone-amber-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--tone-amber)]">
                                Warming
                              </span>
                            )}
                            {!isWarming && sessionGain > 0 && (
                              <span className="inline-flex items-center font-mono text-[11px] font-semibold text-[var(--tone-emerald)]">
                                ↑{sessionGain}
                              </span>
                            )}
                            <span className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                              Lv.{Math.floor(isWarming ? sk.warmLevel : sk.level)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {sk.unlocked && (
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all duration-300',
                              isWarming ? 'bg-[var(--tone-amber)]' : skTheme.barClass
                            )}
                            style={{ width: `${warmPct}%` }}
                          />
                        </div>
                        <span className="w-24 text-right font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {sk.warmLevel.toFixed(1)} / {sk.level.toFixed(1)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Lookahead Queue Preview */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                  <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Lookahead queue ({lookaheadQueue.length})
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Next {upcomingSlice.length} Qs · Σα ={' '}
                  {upcomingSlice.reduce((a, q) => a + q.alpha, 0).toFixed(1)}s
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {queuedTagPreview.map((label) => (
                  <span
                    key={label}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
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
              className="w-full min-h-[48px] text-sm"
            >
              <Zap className="h-4 w-4 fill-current" />
              Start {profile.combos.next} questions ({comboTier})
              <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="hidden sm:block text-center font-mono text-[11px] text-[var(--text-muted)]">
              Press{' '}
              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                Enter
              </kbd>{' '}
              to launch ·{' '}
              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-secondary)]">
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
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Questions answered
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {windowStats.questions.toLocaleString()}
                </div>
              </div>
              <div className="h-9 w-px bg-[var(--border-subtle)]" />
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)]">Mental workload</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--tone-violet)] tabular-nums">
                  {formatWorkload(windowStats.workload)}
                </div>
              </div>
            </div>

            <div className="inline-flex self-start rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1 sm:self-center">
              {(['all', 'month', 'week', 'today'] as StatWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setStatWindow(w)}
                  className={cn(
                    'min-h-[36px] rounded-lg px-3 py-1 font-mono text-[11px] font-medium capitalize transition-colors cursor-pointer',
                    statWindow === w
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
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
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
                  Level history
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Continuous skill progression across all 5 tracks
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center gap-2.5 font-mono text-[11px]">
                  <span className="text-[var(--text-primary)]">● Avg</span>
                  <span className="text-[var(--tone-sky)]">+</span>
                  <span className="text-[var(--accent)]">−</span>
                  <span className="text-[var(--tone-violet)]">×</span>
                  <span className="text-[var(--tone-emerald)]">÷</span>
                  <span className="text-[var(--tone-amber)]">x²</span>
                </div>
                <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
                  <button
                    type="button"
                    onClick={() => setChartScope('session')}
                    className={cn(
                      'min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer transition-colors',
                      chartScope === 'session'
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartScope('all')}
                    className={cn(
                      'min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer transition-colors',
                      chartScope === 'all'
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    All
                  </button>
                </div>
              </div>
            </div>

            {historyChartData.length < 2 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 text-center">
                <Activity className="mb-2.5 h-7 w-7 text-[var(--text-muted)]" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  Complete 2+ rounds to chart your level history
                </p>
                <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                  Tracks overall level alongside +, −, ×, ÷, and Advanced
                </p>
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={historyChartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border-subtle)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="round"
                      tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={['dataMin - 1', 'dataMax + 2']}
                      tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '0.75rem',
                        color: 'var(--text-primary)',
                        fontSize: '11px',
                        fontFamily: 'JetBrains Mono, monospace',
                        boxShadow: 'var(--glass-shadow-elevated)',
                      }}
                      labelStyle={{ color: 'var(--text-secondary)', marginBottom: '4px' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="overall"
                      name="Overall"
                      stroke="var(--text-primary)"
                      strokeWidth={2.5}
                      dot={{ r: 2.5, fill: 'var(--text-primary)' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="add"
                      name="Add"
                      stroke="var(--tone-sky)"
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="sub"
                      name="Sub"
                      stroke="var(--accent)"
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="mul"
                      name="Mul"
                      stroke="var(--tone-violet)"
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="div"
                      name="Div"
                      stroke="var(--tone-emerald)"
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="advanced"
                      name="Advanced"
                      stroke="var(--tone-amber)"
                      strokeWidth={1.6}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          {/* Personal Weakness Targeting */}
          <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Target className="h-4 w-4 text-[var(--tone-amber)]" />
                  Personal weakness targeting
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Tags ranked by decayed speed ratio (r = t / α) and tip reveal rate
                </p>
              </div>
              <Badge tone="neutral">{Object.keys(profile.tagStats).length} tags tracked</Badge>
            </div>

            {topWeaknesses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 py-7 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-[var(--text-muted)]" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  Play a round to populate personal speed &amp; weakness telemetry.
                </p>
                <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                  The 35-item lookahead queue automatically prioritizes slower patterns.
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
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2.5"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--text-primary)]">
                            {TAG_LABELS[tag]}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            {stat.attempts}×
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              isSlow
                                ? 'text-[var(--tone-rose)]'
                                : isMild
                                  ? 'text-[var(--tone-amber)]'
                                  : 'text-[var(--tone-emerald)]'
                            )}
                          >
                            {stat.ratioEma.toFixed(2)}× ref
                          </span>
                          {stat.abortEma > 0.05 && (
                            <span className="rounded-md bg-[var(--tone-rose-soft)] px-1.5 py-0.5 text-[10px] text-[var(--tone-rose)]">
                              {Math.round(stat.abortEma * 100)}% tip
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            isSlow
                              ? 'bg-[var(--tone-rose)]'
                              : isMild
                                ? 'bg-[var(--tone-amber)]'
                                : 'bg-[var(--tone-emerald)]'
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
