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
import { AdaptiveMathTrainer } from '@/components/math/AdaptiveMathTrainer';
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
      setConfigError('Select at least one arithmetic operation before launching.');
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

  const maxProjected = Math.max(config.duration / 1.5, score, botScore, 1);
  const userPct = Math.min((score / maxProjected) * 100, 100);
  const botPct = Math.min((botScore / maxProjected) * 100, 100);
  const delta = score - botScore;

  return (
    <div className="mx-auto w-full max-w-7xl">
      {(labMode === 'adaptive' || view === 'dashboard') && (
        <PageHeader
          backTo="/"
          backLabel="Hub"
          badge="MTH-03 · EXECUTION MATH"
          badgeTone="sky"
          title="Execution"
          accentWord="Math"
          accentColor="text-sky-400"
          subtitle={
            labMode === 'adaptive'
              ? 'Adaptive continuous-level progression (Lv. 1–100) with frozen cognitive-load scoring, log-logistic percentiles & personal weakness targeting.'
              : 'High-frequency mental arithmetic drill with configurable operand ranges, invisible memory mode, and Bot Race.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-lg border border-slate-800 bg-[#080d16] p-1">
                <button
                  type="button"
                  onClick={() => setLabMode('adaptive')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                    labMode === 'adaptive'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  <Brain className="h-3.5 w-3.5" />
                  Adaptive Trainer
                </button>
                <button
                  type="button"
                  onClick={() => setLabMode('classic')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                    labMode === 'classic'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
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
                    Cloud Sync
                  </Badge>
                ) : (
                  <>
                    <Badge tone="amber">
                      <HardDrive className="h-3 w-3" />
                      Local Mode
                    </Badge>
                    {scores.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={handleClearLocal}>
                        <Trash2 className="h-3.5 w-3.5" />
                        Reset Local
                      </Button>
                    )}
                  </>
                ))}
            </div>
          }
        />
      )}

      {labMode === 'adaptive' ? (
        <AdaptiveMathTrainer />
      ) : (
        <>
          {view === 'dashboard' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Configuration Panel */}
            <div className="lg:col-span-5">
              <Panel accent="sky" className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
                      <Calculator className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold tracking-wide text-slate-100">
                        Drill Configuration
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Auto-saved locally · Instant match execution
                      </p>
                    </div>
                  </div>
                  <Badge tone="sky">V2.0</Badge>
                </div>

                {/* Addition / Subtraction */}
                <div className="space-y-3 rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2.5 select-none">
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
                        className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                      />
                      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-200">
                        Addition
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 select-none">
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
                        className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                      />
                      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-200">
                        Subtraction
                      </span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1 font-mono text-xs text-slate-500">
                    <input
                      type="number"
                      aria-label="Addition first operand min"
                      value={config.add.min1}
                      onChange={(e) => handleRangeChange('add', 'min1', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span>to</span>
                    <input
                      type="number"
                      aria-label="Addition first operand max"
                      value={config.add.max1}
                      onChange={(e) => handleRangeChange('add', 'max1', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span className="px-1 text-sm font-bold text-slate-400">+</span>
                    <input
                      type="number"
                      aria-label="Addition second operand min"
                      value={config.add.min2}
                      onChange={(e) => handleRangeChange('add', 'min2', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span>to</span>
                    <input
                      type="number"
                      aria-label="Addition second operand max"
                      value={config.add.max2}
                      onChange={(e) => handleRangeChange('add', 'max2', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {/* Multiplication / Division */}
                <div className="space-y-3 rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2.5 select-none">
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
                        className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                      />
                      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-200">
                        Multiplication
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 select-none">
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
                        className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-sky-500"
                      />
                      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-200">
                        Division
                      </span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1 font-mono text-xs text-slate-500">
                    <input
                      type="number"
                      aria-label="Multiplication first operand min"
                      value={config.mul.min1}
                      onChange={(e) => handleRangeChange('mul', 'min1', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span>to</span>
                    <input
                      type="number"
                      aria-label="Multiplication first operand max"
                      value={config.mul.max1}
                      onChange={(e) => handleRangeChange('mul', 'max1', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span className="px-1 text-sm font-bold text-slate-400">×</span>
                    <input
                      type="number"
                      aria-label="Multiplication second operand min"
                      value={config.mul.min2}
                      onChange={(e) => handleRangeChange('mul', 'min2', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                    <span>to</span>
                    <input
                      type="number"
                      aria-label="Multiplication second operand max"
                      value={config.mul.max2}
                      onChange={(e) => handleRangeChange('mul', 'max2', e.target.value)}
                      className="w-14 rounded-lg border border-slate-700/90 bg-slate-900 px-2 py-1 text-center font-bold text-sky-400 outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {/* Duration & Bot Speed */}
                <div className="space-y-4 rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        Session Duration
                      </span>
                      <span className="font-mono text-xs font-bold text-sky-400">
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
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        Bot Cadence
                      </span>
                      <span className="font-mono text-xs font-bold text-rose-400">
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
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, botRace: !p.botRace }))}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer',
                      config.botRace
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                    )}
                  >
                    <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]">
                      <Bot className="h-4 w-4" />
                      Bot Race
                    </span>
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        config.botRace ? 'bg-rose-400 shadow-[0_0_8px_#fb7185]' : 'bg-slate-700'
                      )}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, invisible: !p.invisible }))}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer',
                      config.invisible
                        ? 'border-violet-500/40 bg-violet-500/10 text-violet-300'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                    )}
                  >
                    <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]">
                      <EyeOff className="h-4 w-4" />
                      Invisible
                    </span>
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        config.invisible
                          ? 'bg-violet-400 shadow-[0_0_8px_#a78bfa]'
                          : 'bg-slate-700'
                      )}
                    />
                  </button>
                </div>

                {configError && (
                  <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {configError}
                  </div>
                )}

                <Button
                  variant="primary"
                  size="lg"
                  onClick={startSession}
                  className="w-full py-3.5 text-sm uppercase tracking-[0.14em]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Start Session
                </Button>
              </Panel>
            </div>

            {/* KPIs & Telemetry Chart */}
            <div className="space-y-6 lg:col-span-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <MetricTile
                  label="Personal Best"
                  value={loadingScores ? '—' : stats.pb}
                  sublabel="pts"
                  tone="sky"
                />
                <MetricTile
                  label="Avg Speed"
                  value={loadingScores ? '—' : stats.avgSpeed.toFixed(2)}
                  sublabel="s / eq"
                  tone="violet"
                />
                <MetricTile
                  label="Total Sessions"
                  value={loadingScores ? '—' : stats.totalSessions}
                  sublabel="runs"
                  tone="emerald"
                />
              </div>

              <Panel className="flex flex-col">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                      <Activity className="h-4 w-4 text-sky-400" />
                      Performance Telemetry
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Score (area) &amp; average solve time (dashed) across last 20 sessions
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-[10px] font-semibold uppercase tracking-[0.12em]">
                    <span className="flex items-center gap-1.5 text-sky-400">
                      <span className="h-2 w-2 rounded-full bg-sky-400" />
                      Score
                    </span>
                    <span className="flex items-center gap-1.5 text-violet-400">
                      <span className="h-2 w-2 rounded-full bg-violet-400" />
                      Speed (s/eq)
                    </span>
                  </div>
                </div>

                <div className="h-[310px] w-full">
                  {chartData.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 text-center">
                      <Zap className="mb-2 h-6 w-6 text-slate-600" />
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                        No Telemetry Recorded
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Complete a drill session to plot score &amp; execution speed.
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
                            <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          stroke="rgba(148,163,184,0.08)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="idx"
                          stroke="#475569"
                          tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          yAxisId="left"
                          stroke="#38bdf8"
                          tick={{ fill: '#38bdf8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                          allowDecimals={false}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          reversed
                          stroke="#a78bfa"
                          tick={{ fill: '#a78bfa', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0c121e',
                            borderColor: '#1e293b',
                            borderRadius: '0.75rem',
                            fontSize: '12px',
                            fontFamily: 'JetBrains Mono, monospace',
                          }}
                          labelStyle={{ color: '#94a3b8', marginBottom: '4px' }}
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
                          stroke="#38bdf8"
                          strokeWidth={2.5}
                          fill="url(#mathScoreGrad)"
                          dot={{ r: 3.5, fill: '#38bdf8', strokeWidth: 0 }}
                          activeDot={{ r: 5, fill: '#7dd3fc' }}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="speed"
                          name="Speed"
                          stroke="#a78bfa"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          dot={{ r: 3, fill: '#a78bfa', strokeWidth: 0 }}
                          activeDot={{ r: 5, fill: '#c4b5fd' }}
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
        <div className="mx-auto max-w-4xl py-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0c121e] px-4 py-3">
            <div className="flex items-center gap-3">
              <Badge tone="sky">LIVE DRILL</Badge>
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
              <div className="hidden items-center gap-1.5 font-mono text-xs text-slate-400 sm:flex">
                <Flame className="h-3.5 w-3.5 text-violet-400" />
                Pace:{' '}
                <span className="font-bold text-slate-200">
                  {liveAvgSpeed > 0 ? `${liveAvgSpeed.toFixed(2)}s` : '—'}
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={abortSession}>
                <X className="h-4 w-4" />
                Abort [Esc]
              </Button>
            </div>
          </div>

          <div
            className={cn(
              'relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0c121e] p-8 shadow-2xl transition-colors duration-100 sm:p-12',
              flashCorrect && 'border-emerald-500/60 bg-emerald-950/60'
            )}
          >
            {/* Bot Race Comparison Bar */}
            {config.botRace && (
              <div className="mb-8 rounded-xl border border-slate-800/90 bg-slate-950/70 p-4">
                <div className="mb-3 flex items-center justify-between text-[11px] font-mono">
                  <span className="font-bold text-slate-400 uppercase tracking-wider">
                    Head-to-Head Telemetry
                  </span>
                  <span
                    className={cn(
                      'font-bold',
                      delta > 0
                        ? 'text-emerald-400'
                        : delta < 0
                          ? 'text-rose-400'
                          : 'text-slate-400'
                    )}
                  >
                    {delta > 0 ? `+${delta} AHEAD` : delta < 0 ? `${delta} BEHIND` : 'LEVEL'}
                  </span>
                </div>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <span className="w-10 font-mono text-[11px] font-bold text-sky-400">
                      YOU
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.6)] transition-all duration-200"
                        style={{ width: `${userPct}%` }}
                      />
                    </div>
                    <span className="w-9 text-right font-mono text-xs font-bold text-sky-300 tabular-nums">
                      {score}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-10 font-mono text-[11px] font-bold text-rose-400">
                      BOT
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.6)] transition-all duration-200"
                        style={{ width: `${botPct}%` }}
                      />
                    </div>
                    <span className="w-9 text-right font-mono text-xs font-bold text-rose-300 tabular-nums">
                      {botScore}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Live Clock & Score */}
            <div className="mb-10 flex items-center justify-between">
              <div>
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  Clock
                </span>
                <div
                  className={cn(
                    'mt-1 font-mono text-4xl font-extrabold tabular-nums sm:text-5xl',
                    timeLeft <= 10 ? 'text-rose-400' : 'text-slate-50'
                  )}
                >
                  {timeLeft}s
                </div>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Score
                </span>
                <div className="mt-1 font-mono text-4xl font-extrabold text-sky-400 tabular-nums sm:text-5xl">
                  {score}
                </div>
              </div>
            </div>

            {/* Equation */}
            <div className="py-8 text-center sm:py-12">
              <div
                className={cn(
                  'select-none font-mono text-6xl font-extrabold tracking-tight text-slate-50 tabular-nums transition-opacity duration-300 sm:text-8xl',
                  isFaded ? 'opacity-0' : 'opacity-100'
                )}
              >
                {problem?.eq ?? '—'}
              </div>
            </div>

            {/* Auto-submit numeric input */}
            <div className="mx-auto max-w-sm">
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                placeholder="?"
                value={answerInput}
                onChange={(e) => handleAnswerChange(e.target.value)}
                className="w-full border-b-2 border-slate-700 bg-transparent py-3 text-center font-mono text-5xl font-bold text-sky-400 placeholder-slate-800 outline-none transition-colors focus:border-sky-400 sm:text-6xl"
              />
              <p className="mt-3 text-center font-mono text-[11px] text-slate-500">
                Auto-advances on exact match · Press Esc to abort
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Session Summary View */}
      {view === 'summary' && summary && (
        <div className="mx-auto max-w-4xl py-4">
          <Panel accent={summary.isNewPb ? 'emerald' : 'sky'} className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Badge tone="sky">SESSION COMPLETE</Badge>
                  {summary.isNewPb && (
                    <Badge tone="emerald">
                      <Trophy className="h-3 w-3" />
                      New Personal Best
                    </Badge>
                  )}
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-50">
                  {summary.botRace
                    ? summary.score > summary.botScore
                      ? 'Victory — You Beat the Bot'
                      : summary.score < summary.botScore
                        ? 'Defeat — The Bot Outpaced You'
                        : 'Dead Heat — Draw Against Bot'
                    : 'Execution Drill Summary'}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {summary.duration}s session · Saved to{' '}
                  {user ? 'Cloud Sync' : 'Local Storage'}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <Button variant="secondary" onClick={() => setView('dashboard')}>
                  Dashboard
                </Button>
                <Button variant="primary" onClick={startSession}>
                  <RotateCcw className="h-4 w-4" />
                  Run Again
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <MetricTile label="Final Score" value={summary.score} sublabel="solved" tone="sky" />
              <MetricTile
                label="Avg Execution"
                value={summary.avgSpeed.toFixed(2)}
                sublabel="s / eq"
                tone="violet"
              />
              <MetricTile
                label="Bot Score"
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
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Equation Split Log ({summary.history.length})
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    Fastest:{' '}
                    {Math.min(...summary.history.map((h) => h.time)).toFixed(2)}s
                  </span>
                </div>
                <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {summary.history.map((item, index) => (
                    <div
                      key={`${item.eq}-${index}`}
                      className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 font-mono text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="text-slate-300">
                          {item.eq} ={' '}
                          <span className="font-bold text-sky-400">{item.answer}</span>
                        </span>
                      </div>
                      <span className="text-slate-500">{item.time.toFixed(2)}s</span>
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
