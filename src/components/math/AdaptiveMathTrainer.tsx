import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Gauge,
  HelpCircle,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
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
  applyRoundOutcome,
  buildLookaheadQueue,
  calibrateProfileLevel,
  computeOverallSkillLevel,
  computeOverallWarmRatio,
  createDefaultProfile,
  evaluateAttempt,
  getComboTier,
  getEnabledSkills,
  getTopWeaknessTags,
  loadAdaptiveProfile,
  saveAdaptiveProfile,
} from '@/lib/adaptiveMath/engine';
import {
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
const ALL_SKILLS: SkillId[] = ['add', 'sub', 'mul', 'div'];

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
  aborted,
}: {
  percentile: number;
  threshold: number;
  aborted: boolean;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, percentile)) * 100);
  const threshPct = Math.round(threshold * 100);
  const r = 46;
  const circ = 2 * Math.PI * r;
  const strokeDashoffset = circ * (1 - pct / 100);

  const color = aborted
    ? '#f43f5e'
    : pct >= threshPct
      ? '#10b981'
      : pct >= threshPct - 15
        ? '#f59e0b'
        : '#38bdf8';

  // Position of threshold marker dot on circle (starts at -90deg top)
  const angleRad = ((threshPct / 100) * 360 - 90) * (Math.PI / 180);
  const mx = 56 + r * Math.cos(angleRad);
  const my = 56 + r * Math.sin(angleRad);

  return (
    <div className="relative flex flex-col items-center">
      <svg className="h-32 w-32" viewBox="0 0 112 112">
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke="#1e293b"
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
          fill="#f8fafc"
          stroke="#06090f"
          strokeWidth="1.5"
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-2xl font-black text-slate-50 tabular-nums">
          {aborted ? '—' : `${pct}%`}
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-slate-500">
          SPEED PCT
        </span>
      </div>
      <span className="mt-1 font-mono text-[10px] text-slate-500">
        Target ≥ {threshPct}th pct
      </span>
    </div>
  );
}

export function AdaptiveMathTrainer() {
  const [profile, setProfile] = useState<AdaptiveProfileState>(loadAdaptiveProfile);
  const [view, setView] = useState<TrainerView>('dashboard');
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calibrateLevel, setCalibrateLevel] = useState<number>(() =>
    Math.floor(computeOverallSkillLevel(loadAdaptiveProfile()))
  );

  // Lookahead queue preview for the upcoming round
  const [queuedRound, setQueuedRound] = useState<AdaptiveProblem[]>(() => {
    const initial = loadAdaptiveProfile();
    return buildLookaheadQueue(initial, initial.combos.next);
  });

  // Active round state
  const [activeQueue, setActiveQueue] = useState<AdaptiveProblem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [flashCorrect, setFlashCorrect] = useState(false);
  const [timeRemainingFrac, setTimeRemainingFrac] = useState(1);
  const [timeRemainingSec, setTimeRemainingSec] = useState(10);
  const [roundWorkload, setRoundWorkload] = useState(0);

  // Post-round summary state
  const [lastSummary, setLastSummary] = useState<RoundOutcomeSummary | null>(null);
  const [expandedAttemptIdx, setExpandedAttemptIdx] = useState<number | null>(null);

  const attemptsRef = useRef<QuestionAttemptResult[]>([]);
  const questionStartRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeQueueRef = useRef<AdaptiveProblem[]>([]);
  const currentIndexRef = useRef<number>(0);
  const profileRef = useRef<AdaptiveProfileState>(profile);
  const finishedRoundRef = useRef<boolean>(false);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const stopQuestionTimer = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopQuestionTimer();
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, [stopQuestionTimer]);

  const finalizeRound = useCallback(
    (finalAttempts: QuestionAttemptResult[]) => {
      if (finishedRoundRef.current) return;
      finishedRoundRef.current = true;
      stopQuestionTimer();

      const { nextProfile, summary } = applyRoundOutcome(profileRef.current, finalAttempts);
      setProfile(nextProfile);
      setLastSummary(summary);
      setExpandedAttemptIdx(null);
      setQueuedRound(buildLookaheadQueue(nextProfile, nextProfile.combos.next));
      setView('summary');
    },
    [stopQuestionTimer]
  );

  const beginQuestionClock = useCallback(
    (problem: AdaptiveProblem) => {
      stopQuestionTimer();
      questionStartRef.current = performance.now();
      setTimeRemainingFrac(1);
      setTimeRemainingSec(problem.timeoutSec);

      const tick = () => {
        if (finishedRoundRef.current) return;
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
    const queue =
      queuedRound.length === profileRef.current.combos.next
        ? queuedRound
        : buildLookaheadQueue(profileRef.current, profileRef.current.combos.next);

    finishedRoundRef.current = false;
    attemptsRef.current = [];
    activeQueueRef.current = queue;
    currentIndexRef.current = 0;

    setActiveQueue(queue);
    setCurrentIndex(0);
    setAnswerInput('');
    setRoundWorkload(0);
    setFlashCorrect(false);
    setView('playing');

    if (queue[0]) {
      beginQuestionClock(queue[0]);
    }

    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 25);
  }, [beginQuestionClock, queuedRound]);

  const abortCurrentQuestion = useCallback(() => {
    if (view !== 'playing' || finishedRoundRef.current) return;
    const problem = activeQueueRef.current[currentIndexRef.current];
    if (!problem) return;

    const elapsedSec = (performance.now() - questionStartRef.current) / 1000;
    const aborted = evaluateAttempt(problem, elapsedSec, 'aborted');
    finalizeRound([...attemptsRef.current, aborted]);
  }, [finalizeRound, view]);

  const processInputString = useCallback(
    (raw: string) => {
      if (finishedRoundRef.current) return;
      const problem = activeQueueRef.current[currentIndexRef.current];
      if (!problem) return;

      const cleaned = raw.replace(/[^0-9]/g, '');
      setAnswerInput(cleaned);

      if (cleaned === '') return;
      const expectedStr = String(problem.answer);
      if (cleaned === expectedStr) {
        const elapsedSec = (performance.now() - questionStartRef.current) / 1000;
        const solved = evaluateAttempt(problem, elapsedSec, 'solved');
        attemptsRef.current = [...attemptsRef.current, solved];
        setRoundWorkload((w) => Number((w + problem.alpha).toFixed(1)));

        if (flashTimerRef.current !== null) {
          window.clearTimeout(flashTimerRef.current);
        }
        setFlashCorrect(true);
        flashTimerRef.current = window.setTimeout(() => setFlashCorrect(false), 120);

        const nextIdx = currentIndexRef.current + 1;
        if (nextIdx >= activeQueueRef.current.length) {
          finalizeRound(attemptsRef.current);
        } else {
          currentIndexRef.current = nextIdx;
          setCurrentIndex(nextIdx);
          setAnswerInput('');
          beginQuestionClock(activeQueueRef.current[nextIdx]);
        }
      }
    },
    [beginQuestionClock, finalizeRound]
  );

  // Global keyboard controls across Dashboard, Playing, and Summary
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (view === 'playing') {
        if (e.key === 'Escape') {
          e.preventDefault();
          abortCurrentQuestion();
          return;
        }
        if (e.key === ' ') {
          e.preventDefault();
          setAnswerInput('');
          return;
        }
        // If focus slipped off the input, still capture digits & Backspace seamlessly
        if (!isInputFocused) {
          if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            processInputString(answerInput + e.key);
          } else if (e.key === 'Backspace') {
            e.preventDefault();
            setAnswerInput((prev) => prev.slice(0, -1));
          }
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
  }, [abortCurrentQuestion, answerInput, processInputString, showCalibrate, startRound, view]);

  const toggleSkill = (skill: SkillId) => {
    const enabled = getEnabledSkills(profile);
    if (profile.skills[skill].enabled && enabled.length <= 1) return; // keep at least one active

    const updated: AdaptiveProfileState = {
      ...profile,
      skills: {
        ...profile.skills,
        [skill]: {
          ...profile.skills[skill],
          enabled: !profile.skills[skill].enabled,
        },
      },
    };
    saveAdaptiveProfile(updated);
    setProfile(updated);
    setQueuedRound(buildLookaheadQueue(updated, updated.combos.next));
  };

  const handleSpeedPreset = (preset: SpeedTargetPreset) => {
    const updated: AdaptiveProfileState = { ...profile, speedPreset: preset };
    saveAdaptiveProfile(updated);
    setProfile(updated);
  };

  const handleApplyCalibration = () => {
    const updated = calibrateProfileLevel(profile, calibrateLevel);
    setProfile(updated);
    setQueuedRound(buildLookaheadQueue(updated, updated.combos.next));
    setShowCalibrate(false);
  };

  const handleResetProfile = () => {
    if (!window.confirm('Reset all Adaptive Trainer levels, weakness stats, and history?')) return;
    const fresh = createDefaultProfile(1.0);
    saveAdaptiveProfile(fresh);
    setProfile(fresh);
    setLastSummary(null);
    setQueuedRound(buildLookaheadQueue(fresh, fresh.combos.next));
    setShowCalibrate(false);
  };

  const overallLevel = useMemo(() => computeOverallSkillLevel(profile), [profile]);
  const warmRatio = useMemo(() => computeOverallWarmRatio(profile), [profile]);
  const comboTier = getComboTier(profile.combos.next);
  const topWeaknesses = useMemo(() => getTopWeaknessTags(profile, 6), [profile]);
  const activeProblem = activeQueue[currentIndex] ?? null;

  const queuedTagPreview = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of queuedRound) {
      for (const t of q.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([tag]) => TAG_LABELS[tag as keyof typeof TAG_LABELS] ?? tag);
  }, [queuedRound]);

  const historyChartData = useMemo(() => {
    return profile.history.slice(-25).map((pt) => ({
      round: `R${pt.round}`,
      overall: Number(pt.overallLevel.toFixed(1)),
      add: Number(pt.add.toFixed(1)),
      sub: Number(pt.sub.toFixed(1)),
      mul: Number(pt.mul.toFixed(1)),
      div: Number(pt.div.toFixed(1)),
      pct: pt.roundPercentile,
    }));
  }, [profile.history]);

  // --- PLAYING VIEW ---
  if (view === 'playing' && activeProblem) {
    const urgent = timeRemainingFrac < 0.25;
    const warning = !urgent && timeRemainingFrac < 0.5;
    const timerBarColor = urgent
      ? 'bg-rose-500'
      : warning
        ? 'bg-amber-400'
        : 'bg-sky-400';

    return (
      <div className="mx-auto max-w-4xl py-2">
        {/* Top Combo HUD */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0c121e] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Badge tone={comboTierBadgeTone(comboTier)}>
              <Flame className="h-3 w-3" />
              {comboTier} Combo
            </Badge>
            <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
              {currentIndex + 1} / {activeQueue.length}
            </span>
            <div className="hidden sm:flex items-center gap-1">
              {activeQueue.map((q, idx) => (
                <span
                  key={q.id}
                  className={cn(
                    'h-1.5 w-5 rounded-full transition-all',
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
                Problem Target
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
              Reveal (Esc)
            </Button>
          </div>
        </div>

        {/* Main Execution Card */}
        <div
          className={cn(
            'relative overflow-hidden rounded-2xl border bg-[#0c121e] shadow-[0_20px_70px_rgba(0,0,0,0.6)] transition-colors duration-100',
            flashCorrect
              ? 'border-emerald-500/70 bg-emerald-950/35'
              : urgent
                ? 'border-rose-500/40'
                : 'border-slate-800/90'
          )}
        >
          {/* Per-Question Countdown Bar */}
          <div className="h-1.5 w-full bg-slate-900">
            <div
              className={cn('h-full transition-[background-color] duration-200', timerBarColor)}
              style={{ width: `${Math.max(0, Math.min(100, timeRemainingFrac * 100))}%` }}
            />
          </div>

          <div className="px-6 py-12 sm:px-10 sm:py-16 flex flex-col items-center text-center">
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

            {/* Clickable Equation (click = abort & reveal steps) */}
            <button
              type="button"
              onClick={abortCurrentQuestion}
              title="Click or press Esc to reveal step-by-step mental math breakdown"
              className="group my-4 cursor-pointer rounded-xl px-6 py-3 transition-colors hover:bg-slate-900/70 focus:outline-none"
            >
              <div className="font-mono text-5xl font-black tracking-tight text-slate-50 sm:text-7xl tabular-nums">
                {activeProblem.eq}
              </div>
              <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-600 opacity-0 transition-opacity group-hover:opacity-100">
                Click to abort &amp; reveal mental steps
              </div>
            </button>

            {/* Auto-submit Exact Match Input */}
            <div className="mt-4 w-full max-w-xs">
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={answerInput}
                onChange={(e) => processInputString(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === ' ') {
                    e.preventDefault();
                    setAnswerInput('');
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    abortCurrentQuestion();
                  }
                }}
                placeholder="?"
                aria-label="Mental math answer"
                className="w-full rounded-xl border border-slate-700/80 bg-[#06090f] px-4 py-4 text-center font-mono text-4xl font-bold text-sky-400 placeholder-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 tabular-nums"
              />
            </div>

            <div className="mt-6 flex items-center gap-2 font-mono text-xs text-slate-500 tabular-nums">
              <Clock className={cn('h-3.5 w-3.5', urgent ? 'text-rose-400' : 'text-slate-500')} />
              <span className={cn(urgent && 'font-bold text-rose-400')}>
                {timeRemainingSec.toFixed(1)}s remaining
              </span>
            </div>
          </div>
        </div>

        {/* Shortcut Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-mono text-[11px] text-slate-500">
          <span>
            <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">
              0–9
            </kbd>{' '}
            Auto-Submit Exact Match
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
            Abort &amp; Steps
          </span>
        </div>
      </div>
    );
  }

  // --- POST-ROUND SUMMARY VIEW ---
  if (view === 'summary' && lastSummary) {
    const isFailed = lastSummary.status === 'aborted' || lastSummary.status === 'timeout';
    const outcomeHeader = {
      advanced: {
        title: 'Mastery Cleared — Skill Level Advanced',
        subtitle: `Combo grew to ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'emerald' as const,
      },
      warming: {
        title: 'Warm-Up Climbing Toward Peak Level',
        subtitle: `Clean round above ${Math.round(lastSummary.masteryThreshold * 100)}th percentile. Combo → ${lastSummary.comboTierAfter} (${lastSummary.nextComboLength} Qs).`,
        tone: 'sky' as const,
      },
      hold: {
        title: 'Solved — Holding Difficulty to Build Speed',
        subtitle: `Round speed (${Math.round(lastSummary.roundPercentile * 100)}th pct) was below target (${Math.round(lastSummary.masteryThreshold * 100)}th pct). Serving fresh variations at current level.`,
        tone: 'amber' as const,
      },
      aborted: {
        title: 'Aborted — Mental Math Strategy Revealed',
        subtitle: 'No penalty to Skill Level. Next combo resets to Basic (3 Qs) to rebuild momentum.',
        tone: 'rose' as const,
      },
      timeout: {
        title: 'Time Expired — Mental Math Strategy Revealed',
        subtitle: 'No penalty to Skill Level. Review the steps below; next combo resets to Basic (3 Qs).',
        tone: 'rose' as const,
      },
    }[lastSummary.status];

    return (
      <div className="space-y-6">
        {/* Outcome Banner + Percentile Dial */}
        <Panel accent={outcomeHeader.tone}>
          <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
            <div className="flex-1 space-y-2 text-center md:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <Badge tone={outcomeHeader.tone}>Round #{lastSummary.roundNumber}</Badge>
                <Badge tone={comboTierBadgeTone(lastSummary.comboTierAfter)}>
                  Next: {lastSummary.comboTierAfter} ({lastSummary.nextComboLength} Qs)
                </Badge>
                <Badge tone="neutral">+{lastSummary.workloadGained.toFixed(1)}s Workload</Badge>
              </div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-50 sm:text-2xl">
                {outcomeHeader.title}
              </h2>
              <p className="text-xs text-slate-400">{outcomeHeader.subtitle}</p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3 md:justify-start">
                <Button variant="primary" size="lg" onClick={startRound}>
                  <Play className="h-4 w-4 fill-current" />
                  Next Round ({lastSummary.nextComboLength} Qs)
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
              aborted={isFailed}
            />
          </div>
        </Panel>

        {/* Step-by-Step Mental Math Breakdown (on Abort / Timeout) */}
        {lastSummary.abortedAttempt && (
          <Panel accent="rose" className="bg-rose-950/15">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-400" />
                <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-rose-300">
                  Mental Math Breakdown
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">
                  Lv.{Math.floor(lastSummary.abortedAttempt.problem.estimatedLevel)} · α{' '}
                  {lastSummary.abortedAttempt.problem.alpha.toFixed(1)}s
                </Badge>
              </div>
            </div>

            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-4 rounded-xl border border-slate-800 bg-[#06090f] px-5 py-4">
              <div className="font-mono text-3xl font-black text-slate-100">
                {lastSummary.abortedAttempt.problem.eq}
              </div>
              <div className="flex items-baseline gap-2 font-mono">
                <span className="text-xs uppercase tracking-widest text-slate-500">Answer</span>
                <span className="text-3xl font-black text-emerald-400">
                  = {lastSummary.abortedAttempt.problem.answer}
                </span>
              </div>
            </div>

            <ol className="space-y-2">
              {lastSummary.abortedAttempt.problem.steps.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 rounded-lg border border-slate-800/80 bg-[#0c121e] px-4 py-2.5 text-xs text-slate-200"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-rose-500/15 font-mono text-[10px] font-bold text-rose-300">
                    {idx + 1}
                  </span>
                  <span className="font-mono leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </Panel>
        )}

        {/* Per-Skill Level & Warm-Up Progress */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {ALL_SKILLS.map((skill) => {
            const sk = profile.skills[skill];
            const delta = lastSummary.skillDeltas[skill];
            const meta = SKILL_META[skill];
            const warmPct = sk.level > 0 ? Math.min(100, (sk.warmLevel / sk.level) * 100) : 100;
            return (
              <div
                key={skill}
                className={cn(
                  'rounded-xl border bg-[#0c121e] p-4',
                  sk.enabled ? 'border-slate-800/90' : 'border-slate-800/40 opacity-45'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className={cn('font-mono text-xs font-bold', meta.accent)}>
                    {meta.symbol} {meta.label}
                  </span>
                  {delta.levelDelta > 0 ? (
                    <span className="font-mono text-[11px] font-bold text-emerald-400">
                      +{delta.levelDelta.toFixed(2)}
                    </span>
                  ) : delta.warmDelta > 0 ? (
                    <span className="font-mono text-[11px] font-bold text-sky-400">
                      +{delta.warmDelta.toFixed(2)} warm
                    </span>
                  ) : null}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-black text-slate-100 tabular-nums">
                    Lv.{Math.floor(sk.level)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    ({sk.level.toFixed(1)})
                  </span>
                </div>
                <div className="mt-2.5">
                  <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-500">
                    <span>Warm-Up</span>
                    <span>
                      {sk.warmLevel.toFixed(1)} / {sk.level.toFixed(1)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={cn('h-full rounded-full transition-all', meta.barClass)}
                      style={{ width: `${warmPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Per-Question Telemetry Table */}
        <Panel>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
              <Gauge className="h-4 w-4 text-sky-400" />
              Round Split Telemetry
            </h3>
            <span className="font-mono text-[10px] text-slate-500">
              Click any row to inspect mental math steps
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Problem</th>
                  <th className="py-2 pr-3">Lv</th>
                  <th className="py-2 pr-3">Time (t)</th>
                  <th className="py-2 pr-3">Ref (α)</th>
                  <th className="py-2 pr-3">Ratio (t/α)</th>
                  <th className="py-2 pr-3">Speed Pct</th>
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
                          <span className="text-emerald-400">{att.problem.answer}</span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-600" />
                          )}
                        </div>
                        {expanded && (
                          <div className="mt-2 space-y-1 rounded-lg border border-slate-800 bg-[#06090f] p-2.5 font-mono text-[11px] font-normal text-slate-300">
                            {att.problem.steps.map((s, si) => (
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
                      <td
                        className={cn(
                          'py-2.5 pr-3 font-mono font-semibold tabular-nums',
                          att.outcome !== 'solved'
                            ? 'text-rose-400'
                            : att.ratio <= 0.85
                              ? 'text-emerald-400'
                              : att.ratio <= 1.15
                                ? 'text-sky-400'
                                : 'text-amber-400'
                        )}
                      >
                        {att.outcome !== 'solved' ? att.outcome.toUpperCase() : `${att.ratio.toFixed(2)}×`}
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
          label="Overall Skill Level"
          value={Math.floor(overallLevel)}
          sublabel={`${overallLevel.toFixed(1)} / 100`}
          tone="sky"
        />
        <MetricTile
          label="Warm-Up Readiness"
          value={`${Math.round(warmRatio * 100)}%`}
          sublabel={warmRatio >= 0.995 ? 'AT PEAK' : 'WARMING UP'}
          tone={warmRatio >= 0.995 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="Next Combo Tier"
          value={comboTier}
          sublabel={`${profile.combos.next} Qs · ${profile.combos.streak} streak`}
          tone={comboTier === 'Ultra' ? 'violet' : comboTier === 'Hyper' ? 'amber' : 'emerald'}
        />
        <MetricTile
          label="Mental Workload"
          value={formatWorkload(profile.mentalWorkload)}
          sublabel={`${profile.totalSolved} solved`}
          tone="violet"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Launchpad + Skill Tracks + Calibration */}
        <div className="space-y-5 lg:col-span-5">
          {/* Launch Card */}
          <Panel accent="sky" className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Brain className="h-4 w-4 text-sky-400" />
                  <h2 className="text-sm font-bold tracking-wide text-slate-100">
                    Adaptive Progression Engine
                  </h2>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Frozen cognitive-load model (<span className="font-mono text-slate-300">ln α = w₀ + wᵀx</span>)
                  with log-logistic speed percentiles (<span className="font-mono text-slate-300">β = 3.0</span>)
                  and personal weakness targeting.
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCalibrateLevel(Math.floor(overallLevel));
                  setShowCalibrate((v) => !v);
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tune
              </Button>
            </div>

            {/* Optional Calibration / Speed Preset Drawer */}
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
                          onClick={() => handleSpeedPreset(key)}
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

                <div className="border-t border-slate-800/80 pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      Baseline Level Calibration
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
                      Set All Tracks to Lv.{calibrateLevel}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={handleResetProfile}>
                      <RotateCcw className="h-3.5 w-3.5 text-rose-400" />
                      Reset All
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Skill Tracks */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Skill Tracks &amp; Warm-Up
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Target: {SPEED_PRESETS[profile.speedPreset].label}
                </span>
              </div>

              {ALL_SKILLS.map((skill) => {
                const sk = profile.skills[skill];
                const meta = SKILL_META[skill];
                const warmPct = sk.level > 0 ? Math.min(100, (sk.warmLevel / sk.level) * 100) : 100;
                const isWarming = sk.warmLevel < sk.level - 0.15;

                return (
                  <div
                    key={skill}
                    className={cn(
                      'rounded-xl border p-3.5 transition-all',
                      sk.enabled
                        ? 'border-slate-800/90 bg-slate-950/60'
                        : 'border-slate-800/40 bg-slate-950/30 opacity-50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2.5 select-none">
                        <input
                          type="checkbox"
                          checked={sk.enabled}
                          onChange={() => toggleSkill(skill)}
                          className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                        />
                        <span className={cn('font-mono text-sm font-black', meta.accent)}>
                          {meta.symbol}
                        </span>
                        <span className="text-xs font-semibold text-slate-200">{meta.label}</span>
                      </label>

                      <div className="flex items-center gap-2">
                        {isWarming && sk.enabled && (
                          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-amber-400">
                            Warm-Up
                          </span>
                        )}
                        <span className="font-mono text-sm font-black text-slate-100 tabular-nums">
                          Lv.{Math.floor(sk.level)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center gap-3">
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
                  </div>
                );
              })}
            </div>

            {/* Lookahead Queue Preview */}
            <div className="rounded-xl border border-slate-800/80 bg-[#06090f] px-4 py-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  <Target className="h-3 w-3 text-sky-400" />
                  Lookahead Queue ({queuedRound.length} Ranked)
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Σα = {queuedRound.reduce((a, q) => a + q.alpha, 0).toFixed(1)}s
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
              Start {comboTier} Round ({profile.combos.next} Qs)
              <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="text-center font-mono text-[10px] text-slate-500">
              Press <kbd className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-slate-300">Enter</kbd> anywhere to launch
            </p>
          </Panel>
        </div>

        {/* Right Column: Level Progression Chart + Personal Weakness Radar */}
        <div className="space-y-6 lg:col-span-7">
          {/* Level History Chart */}
          <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                  <TrendingUp className="h-4 w-4 text-sky-400" />
                  Level Progression History
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Continuous skill progression across completed rounds
                </p>
              </div>
              <div className="flex items-center gap-3 font-mono text-[10px]">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-white" /> Overall
                </span>
                <span className="flex items-center gap-1.5 text-sky-400">+</span>
                <span className="flex items-center gap-1.5 text-cyan-400">−</span>
                <span className="flex items-center gap-1.5 text-violet-400">×</span>
                <span className="flex items-center gap-1.5 text-emerald-400">÷</span>
              </div>
            </div>

            {historyChartData.length < 2 ? (
              <div className="flex h-60 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 text-center">
                <Activity className="mb-2.5 h-7 w-7 text-slate-700" />
                <p className="text-xs font-semibold text-slate-400">
                  Complete 2+ adaptive rounds to chart your level curve
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-600">
                  Overall &amp; per-operation trajectories track automatically
                </p>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={historyChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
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
                    <Line type="monotone" dataKey="overall" name="Overall" stroke="#f8fafc" strokeWidth={2.5} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="add" name="Add" stroke="#38bdf8" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="sub" name="Sub" stroke="#22d3ee" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="mul" name="Mul" stroke="#a78bfa" strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey="div" name="Div" stroke="#10b981" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          {/* Personal Weakness Radar */}
          <Panel>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                  <Target className="h-4 w-4 text-amber-400" />
                  Personal Weakness Targeting
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Cognitive tags ranked by decayed speed ratio (r = t / α) and abort frequency
                </p>
              </div>
              <Badge tone="neutral">{Object.keys(profile.tagStats).length} Tags Tracked</Badge>
            </div>

            {topWeaknesses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-8 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-slate-700" />
                <p className="text-xs text-slate-400">
                  Play a round to populate personal cognitive weakness telemetry.
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-600">
                  Lookahead queue automatically upweights slow carries, borrows, and hard factors.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {topWeaknesses.map(({ tag, stat }) => {
                  const isSlow = stat.ratioEma >= 1.2 || stat.abortEma >= 0.2;
                  const isMild = !isSlow && stat.ratioEma >= 0.98;
                  const barWidth = Math.min(100, Math.round((stat.ratioEma / 2.0) * 100));
                  return (
                    <div
                      key={tag}
                      className="rounded-xl border border-slate-800/80 bg-[#06090f] px-4 py-3"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            {TAG_LABELS[tag]}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {stat.attempts}× seen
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
