import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  Calculator,
  CheckCircle2,
  Clock,
  Cloud,
  EyeOff,
  Flame,
  HardDrive,
  Play,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import {
  clearLocalGameScores,
  fetchGameScores,
  readLocalJSON,
  saveGameScore,
  writeLocalJSON,
} from '@/lib/storage';
import { cn } from '@/lib/cn';
import { Badge, Button, MetricTile, PageHeader, Panel } from '@/components/ui/Primitives';
import {
  AdaptiveMathTrainer,
  type AdaptiveTrainerView,
} from '@/components/math/AdaptiveMathTrainer';
import type { GameScore } from '@/types';

const CONFIG_STORAGE_KEY = 'math_config_bot_v2';
const LAB_MODE_STORAGE_KEY = 'math_lab_mode_v2';

type OpType = 'add' | 'sub' | 'mul' | 'div';
type ViewMode = 'dashboard' | 'playing' | 'summary';
type LabMode = 'adaptive' | 'classic';

interface MathConfig {
  add: { active: boolean; min1: number; max1: number; min2: number; max2: number };
  sub: { active: boolean };
  mul: { active: boolean; min1: number; max1: number; min2: number; max2: number };
  div: { active: boolean };
  duration: number;
  botRace: boolean;
  botSpeed: number;
  invisible: boolean;
}

interface Problem {
  eq: string;
  ans: number;
  op: OpType;
}

interface SolvedEntry {
  eq: string;
  answer: number;
  time: number;
}

interface SessionSummary {
  score: number;
  botScore: number;
  avgSpeed: number;
  duration: number;
  botRace: boolean;
  isNewPb: boolean;
  history: SolvedEntry[];
}

const DEFAULT_CONFIG: MathConfig = {
  add: { active: true, min1: 2, max1: 100, min2: 2, max2: 100 },
  sub: { active: true },
  mul: { active: true, min1: 2, max1: 12, min2: 2, max2: 100 },
  div: { active: true },
  duration: 60,
  botRace: false,
  botSpeed: 3.0,
  invisible: false,
};

function loadInitialConfig(): MathConfig {
  const saved = readLocalJSON<Partial<MathConfig> | null>(CONFIG_STORAGE_KEY, null);
  if (!saved) return DEFAULT_CONFIG;
  return {
    add: {
      active: saved.add?.active ?? DEFAULT_CONFIG.add.active,
      min1: Number.isFinite(saved.add?.min1) ? Number(saved.add?.min1) : DEFAULT_CONFIG.add.min1,
      max1: Number.isFinite(saved.add?.max1) ? Number(saved.add?.max1) : DEFAULT_CONFIG.add.max1,
      min2: Number.isFinite(saved.add?.min2) ? Number(saved.add?.min2) : DEFAULT_CONFIG.add.min2,
      max2: Number.isFinite(saved.add?.max2) ? Number(saved.add?.max2) : DEFAULT_CONFIG.add.max2,
    },
    sub: { active: saved.sub?.active ?? DEFAULT_CONFIG.sub.active },
    mul: {
      active: saved.mul?.active ?? DEFAULT_CONFIG.mul.active,
      min1: Number.isFinite(saved.mul?.min1) ? Number(saved.mul?.min1) : DEFAULT_CONFIG.mul.min1,
      max1: Number.isFinite(saved.mul?.max1) ? Number(saved.mul?.max1) : DEFAULT_CONFIG.mul.max1,
      min2: Number.isFinite(saved.mul?.min2) ? Number(saved.mul?.min2) : DEFAULT_CONFIG.mul.min2,
      max2: Number.isFinite(saved.mul?.max2) ? Number(saved.mul?.max2) : DEFAULT_CONFIG.mul.max2,
    },
    div: { active: saved.div?.active ?? DEFAULT_CONFIG.div.active },
    duration: Number.isFinite(saved.duration)
      ? Math.min(300, Math.max(10, Number(saved.duration)))
      : DEFAULT_CONFIG.duration,
    botRace: saved.botRace ?? DEFAULT_CONFIG.botRace,
    botSpeed: Number.isFinite(saved.botSpeed)
      ? Math.min(5.0, Math.max(0.5, Number(saved.botSpeed)))
      : DEFAULT_CONFIG.botSpeed,
    invisible: saved.invisible ?? DEFAULT_CONFIG.invisible,
  };
}

function getActiveOps(cfg: MathConfig): OpType[] {
  const ops: OpType[] = [];
  if (cfg.add.active) ops.push('add');
  if (cfg.sub.active) ops.push('sub');
  if (cfg.mul.active) ops.push('mul');
  if (cfg.div.active) ops.push('div');
  return ops;
}

function randInt(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function generateProblem(cfg: MathConfig, ops: OpType[]): Problem {
  const op = ops[Math.floor(Math.random() * ops.length)];
  if (op === 'add' || op === 'sub') {
    const a = randInt(cfg.add.min1, cfg.add.max1);
    const b = randInt(cfg.add.min2, cfg.add.max2);
    if (op === 'add') {
      return { eq: `${a} + ${b}`, ans: a + b, op };
    }
    return { eq: `${a + b} − ${a}`, ans: b, op };
  }

  let a = randInt(cfg.mul.min1, cfg.mul.max1);
  const b = randInt(cfg.mul.min2, cfg.mul.max2);
  if (op === 'mul') {
    return { eq: `${a} × ${b}`, ans: a * b, op };
  }
  if (a === 0) a = 1;
  return { eq: `${a * b} ÷ ${a}`, ans: b, op };
}

function formatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

export function MathLabPage() {
  const { user } = useAuth();
  const [labMode, setLabMode] = useState<LabMode>(() =>
    readLocalJSON<LabMode>(LAB_MODE_STORAGE_KEY, 'adaptive')
  );
  const [adaptiveView, setAdaptiveView] = useState<AdaptiveTrainerView>('dashboard');
  const [config, setConfig] = useState<MathConfig>(loadInitialConfig);
  const [scores, setScores] = useState<GameScore[]>([]);
  const [loadingScores, setLoadingScores] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('dashboard');
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [botScore, setBotScore] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [answerInput, setAnswerInput] = useState('');
  const [isFaded, setIsFaded] = useState(false);
  const [flashCorrect, setFlashCorrect] = useState(false);
  const [liveAvgSpeed, setLiveAvgSpeed] = useState<number>(0);
  const [summary, setSummary] = useState<SessionSummary | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const problemStartRef = useRef<number>(0);
  const historyRef = useRef<SolvedEntry[]>([]);
  const scoreRef = useRef<number>(0);
  const botScoreRef = useRef<number>(0);
  const configRef = useRef<MathConfig>(config);
  const activeOpsRef = useRef<OpType[]>([]);
  const fadeTimeoutRef = useRef<number | null>(null);
  const flashTimeoutRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const botIntervalRef = useRef<number | null>(null);
  const pbBeforeSessionRef = useRef<number>(0);
  const userIdRef = useRef<string | null>(user?.id ?? null);

  useEffect(() => {
    writeLocalJSON(LAB_MODE_STORAGE_KEY, labMode);
  }, [labMode]);

  useEffect(() => {
    configRef.current = config;
    writeLocalJSON(CONFIG_STORAGE_KEY, config);
  }, [config]);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  const loadScores = useCallback(async () => {
    setLoadingScores(true);
    try {
      const data = await fetchGameScores('math-lab', user?.id ?? null);
      setScores(data);
    } finally {
      setLoadingScores(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadScores();
  }, [loadScores]);

  const clearSessionTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (botIntervalRef.current !== null) {
      window.clearInterval(botIntervalRef.current);
      botIntervalRef.current = null;
    }
    if (fadeTimeoutRef.current !== null) {
      window.clearTimeout(fadeTimeoutRef.current);
      fadeTimeoutRef.current = null;
    }
    if (flashTimeoutRef.current !== null) {
      window.clearTimeout(flashTimeoutRef.current);
      flashTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSessionTimers();
    };
  }, [clearSessionTimers]);

  const scheduleNextProblem = useCallback((cfg: MathConfig, ops: OpType[]) => {
    if (fadeTimeoutRef.current !== null) {
      window.clearTimeout(fadeTimeoutRef.current);
      fadeTimeoutRef.current = null;
    }
    const next = generateProblem(cfg, ops);
    setProblem(next);
    setAnswerInput('');
    setIsFaded(false);
    problemStartRef.current = Date.now();

    if (cfg.invisible) {
      fadeTimeoutRef.current = window.setTimeout(() => {
        setIsFaded(true);
      }, 1000);
    }
  }, []);

  const finishSession = useCallback(async () => {
    clearSessionTimers();
    const cfg = configRef.current;
    const solvedHistory = [...historyRef.current];
    const finalScore = scoreRef.current;
    const finalBot = botScoreRef.current;
    const avgSpeed =
      solvedHistory.length > 0
        ? Number(
            (
              solvedHistory.reduce((acc, item) => acc + item.time, 0) / solvedHistory.length
            ).toFixed(2)
          )
        : 0;

    const isNewPb = finalScore > pbBeforeSessionRef.current && finalScore > 0;

    setSummary({
      score: finalScore,
      botScore: finalBot,
      avgSpeed,
      duration: cfg.duration,
      botRace: cfg.botRace,
      isNewPb,
      history: solvedHistory,
    });
    setView('summary');

    const saved = await saveGameScore('math-lab', userIdRef.current, finalScore, avgSpeed);
    setScores((prev) => [...prev, saved]);
  }, [clearSessionTimers]);

  const startSession = useCallback(() => {
    const ops = getActiveOps(config);
    if (ops.length === 0) {
      setConfigError('Select at least one arithmetic operation before starting.');
      return;
    }
    setConfigError(null);
    clearSessionTimers();

    activeOpsRef.current = ops;
    historyRef.current = [];
    scoreRef.current = 0;
    botScoreRef.current = 0;
    pbBeforeSessionRef.current =
      scores.length > 0 ? Math.max(...scores.map((s) => s.score)) : 0;

    setScore(0);
    setBotScore(0);
    setLiveAvgSpeed(0);
    setTimeLeft(config.duration);
    setSummary(null);
    setView('playing');

    scheduleNextProblem(config, ops);

    let remaining = config.duration;
    timerIntervalRef.current = window.setInterval(() => {
      remaining -= 1;
      setTimeLeft(remaining);
      if (remaining <= 0) {
        finishSession();
      }
    }, 1000);

    if (config.botRace) {
      botIntervalRef.current = window.setInterval(() => {
        botScoreRef.current += 1;
        setBotScore(botScoreRef.current);
      }, config.botSpeed * 1000);
    }

    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, [clearSessionTimers, config, finishSession, scheduleNextProblem, scores]);

  const abortSession = useCallback(() => {
    clearSessionTimers();
    setView('dashboard');
  }, [clearSessionTimers]);

  useEffect(() => {
    if (view !== 'playing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        abortSession();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abortSession, view]);

  const handleAnswerChange = (raw: string) => {
    // Allow optional leading minus and digits only
    const cleaned = raw.replace(/[^0-9-]/g, '').replace(/(?!^)-/g, '');
    setAnswerInput(cleaned);

    if (!problem || cleaned === '' || cleaned === '-') return;
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isNaN(parsed) && parsed === problem.ans) {
      const elapsed = Number(((Date.now() - problemStartRef.current) / 1000).toFixed(2));
      historyRef.current.push({
        eq: problem.eq,
        answer: problem.ans,
        time: elapsed,
      });
      scoreRef.current += 1;
      setScore(scoreRef.current);

      const avg =
        historyRef.current.reduce((sum, item) => sum + item.time, 0) /
        historyRef.current.length;
      setLiveAvgSpeed(Number(avg.toFixed(2)));

      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
      }
      setFlashCorrect(true);
      flashTimeoutRef.current = window.setTimeout(() => {
        setFlashCorrect(false);
      }, 120);

      scheduleNextProblem(configRef.current, activeOpsRef.current);
    }
  };

  const handleRangeChange = (
    group: 'add' | 'mul',
    field: 'min1' | 'max1' | 'min2' | 'max2',
    value: string
  ) => {
    const parsed = Number.parseInt(value, 10);
    const safeVal = Number.isNaN(parsed) ? 0 : Math.min(9999, Math.max(-999, parsed));
    setConfig((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [field]: safeVal,
      },
    }));
  };

  const handleClearLocal = () => {
    if (!window.confirm('Clear local Math Lab history on this device?')) return;
    clearLocalGameScores('math-lab');
    setScores([]);
  };

  const stats = useMemo(() => {
    if (scores.length === 0) {
      return { pb: 0, avgSpeed: 0, totalSessions: 0 };
    }
    const pb = Math.max(...scores.map((s) => s.score));
    const validSpeeds = scores.filter((s) => s.speed > 0);
    const avgSpeed =
      validSpeeds.length > 0
        ? Number(
            (
              validSpeeds.reduce((sum, s) => sum + s.speed, 0) / validSpeeds.length
            ).toFixed(2)
          )
        : 0;
    return { pb, avgSpeed, totalSessions: scores.length };
  }, [scores]);

  const chartData = useMemo(() => {
    return scores.slice(-20).map((s, idx) => ({
      idx: `#${scores.length - Math.min(scores.length, 20) + idx + 1}`,
      date: formatDateShort(s.played_at),
      score: s.score,
      speed: Number(s.speed.toFixed(2)),
    }));
  }, [scores]);

  const allowNegativeInput = useMemo(
    () =>
      config.add.min1 < 0 ||
      config.add.max1 < 0 ||
      config.add.min2 < 0 ||
      config.add.max2 < 0 ||
      config.mul.min1 < 0 ||
      config.mul.max1 < 0 ||
      config.mul.min2 < 0 ||
      config.mul.max2 < 0 ||
      (problem !== null && problem.ans < 0),
    [config, problem]
  );

  const maxProjected = Math.max(config.duration / 1.5, score, botScore, 1);
  const userPct = Math.min((score / maxProjected) * 100, 100);
  const botPct = Math.min((botScore / maxProjected) * 100, 100);
  const delta = score - botScore;

  const showHeader =
    (labMode === 'adaptive' && adaptiveView !== 'playing') ||
    (labMode === 'classic' && view === 'dashboard');

  return (
    <div className="mx-auto w-full max-w-7xl">
      {showHeader && (
        <PageHeader
          backTo="/"
          backLabel="Overview"
          badge="Execution Math"
          badgeTone="accent"
          title="Execution"
          accentWord="Math"
          subtitle={
            labMode === 'adaptive'
              ? 'Continuous 5-track mental arithmetic trainer with adaptive difficulty and step-by-step tips.'
              : 'Timed mental arithmetic drill with custom operand ranges, invisible memory mode, and Bot Race.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
                <button
                  type="button"
                  onClick={() => setLabMode('adaptive')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 min-h-[38px] text-xs font-medium transition-all cursor-pointer',
                    labMode === 'adaptive'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Brain className="h-3.5 w-3.5" />
                  Adaptive Trainer
                </button>
                <button
                  type="button"
                  onClick={() => setLabMode('classic')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 min-h-[38px] text-xs font-medium transition-all cursor-pointer',
                    labMode === 'classic'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Bot className="h-3.5 w-3.5" />
                  Classic / Bot Race
                </button>
              </div>

              {labMode === 'classic' &&
                (user ? (
                  <Badge tone="emerald">
                    <Cloud className="h-3 w-3" />
                    Cloud synced
                  </Badge>
                ) : (
                  <>
                    <Badge tone="amber">
                      <HardDrive className="h-3 w-3" />
                      Local mode
                    </Badge>
                    {scores.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleClearLocal}
                        className="min-h-[38px]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Reset local
                      </Button>
                    )}
                  </>
                ))}
            </div>
          }
        />
      )}

      {labMode === 'adaptive' ? (
        <AdaptiveMathTrainer onViewChange={setAdaptiveView} />
      ) : (
        <>
          {view === 'dashboard' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Configuration Panel */}
              <div className="lg:col-span-5">
                <Panel accent="sky" className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tone-sky-border)] bg-[var(--tone-sky-soft)] text-[var(--tone-sky)] shrink-0">
                        <Calculator className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                          Drill configuration
                        </h2>
                        <p className="text-xs text-[var(--text-muted)]">
                          Auto-saved locally · Instant match execution
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Addition / Subtraction */}
                  <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2.5 select-none min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={config.add.active}
                          onChange={(e) => {
                            setConfigError(null);
                            setConfig((p) => ({
                              ...p,
                              add: { ...p.add, active: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          Addition
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2.5 select-none min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={config.sub.active}
                          onChange={(e) => {
                            setConfigError(null);
                            setConfig((p) => ({
                              ...p,
                              sub: { active: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          Subtraction
                        </span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 font-mono text-xs text-[var(--text-muted)]">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          aria-label="Addition first operand min"
                          value={config.add.min1}
                          onChange={(e) => handleRangeChange('add', 'min1', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                        <span className="shrink-0">to</span>
                        <input
                          type="number"
                          aria-label="Addition first operand max"
                          value={config.add.max1}
                          onChange={(e) => handleRangeChange('add', 'max1', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-0.5 text-sm font-semibold text-[var(--text-secondary)] shrink-0">
                          +
                        </span>
                        <input
                          type="number"
                          aria-label="Addition second operand min"
                          value={config.add.min2}
                          onChange={(e) => handleRangeChange('add', 'min2', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                        <span className="shrink-0">to</span>
                        <input
                          type="number"
                          aria-label="Addition second operand max"
                          value={config.add.max2}
                          onChange={(e) => handleRangeChange('add', 'max2', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Multiplication / Division */}
                  <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2.5 select-none min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={config.mul.active}
                          onChange={(e) => {
                            setConfigError(null);
                            setConfig((p) => ({
                              ...p,
                              mul: { ...p.mul, active: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          Multiplication
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2.5 select-none min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={config.div.active}
                          onChange={(e) => {
                            setConfigError(null);
                            setConfig((p) => ({
                              ...p,
                              div: { active: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          Division
                        </span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 font-mono text-xs text-[var(--text-muted)]">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          aria-label="Multiplication first operand min"
                          value={config.mul.min1}
                          onChange={(e) => handleRangeChange('mul', 'min1', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                        <span className="shrink-0">to</span>
                        <input
                          type="number"
                          aria-label="Multiplication first operand max"
                          value={config.mul.max1}
                          onChange={(e) => handleRangeChange('mul', 'max1', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-0.5 text-sm font-semibold text-[var(--text-secondary)] shrink-0">
                          ×
                        </span>
                        <input
                          type="number"
                          aria-label="Multiplication second operand min"
                          value={config.mul.min2}
                          onChange={(e) => handleRangeChange('mul', 'min2', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                        <span className="shrink-0">to</span>
                        <input
                          type="number"
                          aria-label="Multiplication second operand max"
                          value={config.mul.max2}
                          onChange={(e) => handleRangeChange('mul', 'max2', e.target.value)}
                          className="glass-input min-w-0 flex-1 min-h-[44px] rounded-xl px-2 py-2 text-center text-base sm:text-sm font-semibold text-[var(--tone-sky)]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Duration & Bot Speed */}
                  <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          Session duration
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--tone-sky)]">
                          {config.duration}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={300}
                        step={10}
                        value={config.duration}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, duration: Number(e.target.value) }))
                        }
                        className="terminal-range w-full"
                      />
                    </div>

                    <div
                      className={cn(
                        'transition-opacity',
                        !config.botRace && 'pointer-events-none opacity-40'
                      )}
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          Bot cadence
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--tone-rose)]">
                          {config.botSpeed.toFixed(1)}s / eq
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={5.0}
                        step={0.5}
                        value={config.botSpeed}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, botSpeed: Number(e.target.value) }))
                        }
                        className="terminal-range w-full"
                      />
                    </div>
                  </div>

                  {/* Modifiers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, botRace: !p.botRace }))}
                      className={cn(
                        'min-h-[48px] flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer',
                        config.botRace
                          ? 'border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)] text-[var(--tone-rose)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      <span className="flex items-center gap-2 text-xs font-medium">
                        <Bot className="h-4 w-4" />
                        Bot race
                      </span>
                      <span
                        className={cn(
                          'h-2.5 w-2.5 rounded-full',
                          config.botRace ? 'bg-[var(--tone-rose)]' : 'bg-[var(--border-strong)]'
                        )}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, invisible: !p.invisible }))}
                      className={cn(
                        'min-h-[48px] flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer',
                        config.invisible
                          ? 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-soft)] text-[var(--tone-violet)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      <span className="flex items-center gap-2 text-xs font-medium">
                        <EyeOff className="h-4 w-4" />
                        Invisible
                      </span>
                      <span
                        className={cn(
                          'h-2.5 w-2.5 rounded-full',
                          config.invisible
                            ? 'bg-[var(--tone-violet)]'
                            : 'bg-[var(--border-strong)]'
                        )}
                      />
                    </button>
                  </div>

                  {configError && (
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--tone-rose)]">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      {configError}
                    </div>
                  )}

                  <Button
                    variant="primary"
                    size="lg"
                    onClick={startSession}
                    className="w-full min-h-[48px] text-sm"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Start session
                  </Button>
                </Panel>
              </div>

              {/* KPIs & Telemetry Chart */}
              <div className="space-y-6 lg:col-span-7">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                  <MetricTile
                    label="Personal best"
                    value={loadingScores ? '—' : stats.pb}
                    sublabel="pts"
                    tone="sky"
                  />
                  <MetricTile
                    label="Average speed"
                    value={loadingScores ? '—' : stats.avgSpeed.toFixed(2)}
                    sublabel="s / eq"
                    tone="violet"
                  />
                  <MetricTile
                    label="Total sessions"
                    value={loadingScores ? '—' : stats.totalSessions}
                    sublabel="runs"
                    tone="emerald"
                  />
                </div>

                <Panel className="flex flex-col">
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <Activity className="h-4 w-4 text-[var(--accent)]" />
                        Performance history
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Score (area) &amp; average solve time (dashed) across last 20 sessions
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-medium">
                      <span className="flex items-center gap-1.5 text-[var(--tone-sky)]">
                        <span className="h-2 w-2 rounded-full bg-[var(--tone-sky)]" />
                        Score
                      </span>
                      <span className="flex items-center gap-1.5 text-[var(--tone-violet)]">
                        <span className="h-2 w-2 rounded-full bg-[var(--tone-violet)]" />
                        Speed (s/eq)
                      </span>
                    </div>
                  </div>

                  <div className="h-[310px] w-full">
                    {chartData.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 text-center">
                        <Zap className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
                        <p className="text-xs font-medium text-[var(--text-secondary)]">
                          No sessions recorded yet
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">
                          Complete a drill session to plot score and execution speed.
                        </p>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={chartData}
                          margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="mathScoreGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="var(--tone-sky)" stopOpacity={0.32} />
                              <stop offset="95%" stopColor="var(--tone-sky)" stopOpacity={0.0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            stroke="var(--border-subtle)"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="idx"
                            stroke="var(--border-strong)"
                            tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            yAxisId="left"
                            stroke="var(--tone-sky)"
                            tick={{ fill: 'var(--tone-sky)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                            tickLine={false}
                            axisLine={false}
                            allowDecimals={false}
                          />
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            reversed
                            stroke="var(--tone-violet)"
                            tick={{
                              fill: 'var(--tone-violet)',
                              fontSize: 11,
                              fontFamily: 'JetBrains Mono',
                            }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-strong)',
                              borderRadius: '0.75rem',
                              color: 'var(--text-primary)',
                              fontSize: '12px',
                              fontFamily: 'JetBrains Mono, monospace',
                              boxShadow: 'var(--glass-shadow-elevated)',
                            }}
                            labelStyle={{ color: 'var(--text-secondary)', marginBottom: '4px' }}
                            formatter={(value: number, name: string) => [
                              name === 'Speed' ? `${value} s/eq` : `${value} pts`,
                              name,
                            ]}
                          />
                          <Area
                            yAxisId="left"
                            type="monotone"
                            dataKey="score"
                            name="Score"
                            stroke="var(--tone-sky)"
                            strokeWidth={2.5}
                            fill="url(#mathScoreGrad)"
                            dot={{ r: 3.5, fill: 'var(--tone-sky)', strokeWidth: 0 }}
                            activeDot={{ r: 5, fill: 'var(--tone-sky)' }}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="speed"
                            name="Speed"
                            stroke="var(--tone-violet)"
                            strokeWidth={2}
                            strokeDasharray="5 5"
                            dot={{ r: 3, fill: 'var(--tone-violet)', strokeWidth: 0 }}
                            activeDot={{ r: 5, fill: 'var(--tone-violet)' }}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Panel>
              </div>
            </div>
          )}

          {/* Full-Focus Active Drill View */}
          {view === 'playing' && (
            <div className="mx-auto max-w-4xl py-2 sm:py-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge tone="sky">Live drill</Badge>
                  {config.invisible && (
                    <Badge tone="violet">
                      <EyeOff className="h-3 w-3" />
                      Invisible
                    </Badge>
                  )}
                  {config.botRace && (
                    <Badge tone="rose">
                      <Bot className="h-3 w-3" />
                      Bot {config.botSpeed.toFixed(1)}s
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <div className="hidden items-center gap-1.5 font-mono text-xs text-[var(--text-secondary)] sm:flex">
                    <Flame className="h-3.5 w-3.5 text-[var(--tone-violet)]" />
                    Pace:{' '}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {liveAvgSpeed > 0 ? `${liveAvgSpeed.toFixed(2)}s` : '—'}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={abortSession}
                    className="min-h-[40px]"
                  >
                    <X className="h-4 w-4" />
                    Abort <span className="hidden sm:inline">[Esc]</span>
                  </Button>
                </div>
              </div>

              <div
                className={cn(
                  'relative overflow-hidden rounded-2xl glass-elevated p-6 transition-colors duration-100 sm:p-12',
                  flashCorrect &&
                    'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)]'
                )}
              >
                {/* Bot Race Comparison Bar */}
                {config.botRace && (
                  <div className="mb-6 sm:mb-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                    <div className="mb-3 flex items-center justify-between text-xs font-mono">
                      <span className="font-semibold text-[var(--text-secondary)]">
                        Head-to-head race
                      </span>
                      <span
                        className={cn(
                          'font-semibold',
                          delta > 0
                            ? 'text-[var(--tone-emerald)]'
                            : delta < 0
                              ? 'text-[var(--tone-rose)]'
                              : 'text-[var(--text-muted)]'
                        )}
                      >
                        {delta > 0 ? `+${delta} ahead` : delta < 0 ? `${delta} behind` : 'Even'}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-3">
                        <span className="w-10 font-mono text-xs font-semibold text-[var(--tone-sky)]">
                          You
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                          <div
                            className="h-full rounded-full bg-[var(--tone-sky)] transition-all duration-200"
                            style={{ width: `${userPct}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-mono text-xs font-semibold text-[var(--tone-sky)] tabular-nums">
                          {score}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="w-10 font-mono text-xs font-semibold text-[var(--tone-rose)]">
                          Bot
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                          <div
                            className="h-full rounded-full bg-[var(--tone-rose)] transition-all duration-200"
                            style={{ width: `${botPct}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-mono text-xs font-semibold text-[var(--tone-rose)] tabular-nums">
                          {botScore}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Live Clock & Score */}
                <div className="mb-6 sm:mb-10 flex items-center justify-between">
                  <div>
                    <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                      <Clock className="h-3.5 w-3.5" />
                      Clock
                    </span>
                    <div
                      className={cn(
                        'mt-1 font-mono text-3xl font-bold tabular-nums sm:text-5xl',
                        timeLeft <= 10 ? 'text-[var(--tone-rose)]' : 'text-[var(--text-primary)]'
                      )}
                    >
                      {timeLeft}s
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Score</span>
                    <div className="mt-1 font-mono text-3xl font-bold text-[var(--accent)] tabular-nums sm:text-5xl">
                      {score}
                    </div>
                  </div>
                </div>

                {/* Equation */}
                <div className="py-6 text-center sm:py-12">
                  <div
                    className={cn(
                      'select-none font-mono text-5xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums transition-opacity duration-300 sm:text-8xl',
                      isFaded ? 'opacity-0' : 'opacity-100'
                    )}
                  >
                    {problem?.eq ?? '—'}
                  </div>
                </div>

                {/* Auto-submit numeric input */}
                <div className="mx-auto max-w-sm">
                  <div className="flex items-center gap-2">
                    {allowNegativeInput && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = answerInput.startsWith('-')
                            ? answerInput.slice(1)
                            : `-${answerInput}`;
                          handleAnswerChange(next);
                          inputRef.current?.focus();
                        }}
                        aria-label="Toggle negative sign"
                        className="glass-pill min-h-[48px] min-w-[48px] rounded-xl font-mono text-xl font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:scale-95 cursor-pointer shrink-0"
                      >
                        ±
                      </button>
                    )}
                    <input
                      ref={inputRef}
                      type="text"
                      inputMode={allowNegativeInput ? 'text' : 'numeric'}
                      autoComplete="off"
                      autoFocus
                      placeholder="?"
                      value={answerInput}
                      onChange={(e) => handleAnswerChange(e.target.value)}
                      className="w-full border-b-2 border-[var(--border-strong)] bg-transparent py-2.5 text-center font-mono text-4xl font-bold text-[var(--accent)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)] sm:text-6xl"
                    />
                  </div>
                  <p className="mt-3 text-center font-mono text-xs text-[var(--text-muted)]">
                    Auto-advances on exact match ·{' '}
                    <span className="hidden sm:inline">Press Esc to abort</span>
                    <span className="sm:hidden">Tap Abort above to exit</span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Session Summary View */}
          {view === 'summary' && summary && (
            <div className="mx-auto max-w-4xl py-2 sm:py-4">
              <Panel accent={summary.isNewPb ? 'emerald' : 'sky'} className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Badge tone="sky">Session complete</Badge>
                      {summary.isNewPb && (
                        <Badge tone="emerald">
                          <Trophy className="h-3 w-3" />
                          New personal best
                        </Badge>
                      )}
                    </div>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-medium tracking-tight text-[var(--text-primary)]">
                      {summary.botRace
                        ? summary.score > summary.botScore
                          ? 'Victory — you beat the bot'
                          : summary.score < summary.botScore
                            ? 'The bot outpaced you'
                            : 'Dead heat — draw against bot'
                        : 'Execution drill summary'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
                      {summary.duration}s session · Saved to{' '}
                      {user ? 'Cloud Sync' : 'Local Storage'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      variant="secondary"
                      size="lg"
                      onClick={() => setView('dashboard')}
                      className="min-h-[44px]"
                    >
                      Dashboard
                    </Button>
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={startSession}
                      className="min-h-[44px]"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Run again
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                  <MetricTile label="Final score" value={summary.score} sublabel="solved" tone="sky" />
                  <MetricTile
                    label="Average execution"
                    value={summary.avgSpeed.toFixed(2)}
                    sublabel="s / eq"
                    tone="violet"
                  />
                  <MetricTile
                    label="Bot score"
                    value={summary.botRace ? summary.botScore : 'N/A'}
                    sublabel={summary.botRace ? `${config.botSpeed.toFixed(1)}s/eq` : 'solo'}
                    tone={
                      !summary.botRace
                        ? 'default'
                        : summary.score >= summary.botScore
                          ? 'emerald'
                          : 'rose'
                    }
                  />
                </div>

                {summary.history.length > 0 && (
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                        Equation split log ({summary.history.length})
                      </h3>
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        Fastest: {Math.min(...summary.history.map((h) => h.time)).toFixed(2)}s
                      </span>
                    </div>
                    <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                      {summary.history.map((item, index) => (
                        <div
                          key={`${item.eq}-${index}`}
                          className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 font-mono text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tone-emerald)] shrink-0" />
                            <span className="text-[var(--text-secondary)]">
                              {item.eq} ={' '}
                              <span className="font-semibold text-[var(--accent)]">
                                {item.answer}
                              </span>
                            </span>
                          </div>
                          <span className="text-[var(--text-muted)]">{item.time.toFixed(2)}s</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
            </div>
          )}
        </>
      )}
    </div>
  );
}
