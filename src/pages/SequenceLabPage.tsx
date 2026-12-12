import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Binary,
  CheckCircle2,
  Clock,
  Cloud,
  Flag,
  HardDrive,
  Infinity as InfinityIcon,
  Keyboard,
  ListChecks,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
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
import type { GameScore } from '@/types';

const CONFIG_STORAGE_KEY = 'seq_config_v3';

type InputMode = 'open' | 'multi';
type ViewMode = 'dashboard' | 'playing' | 'review';
type PatternCategory = 'number' | 'letter';

type GeneratorType =
  | 'arithmetic'
  | 'double_arithmetic'
  | 'alternating_arithmetic'
  | 'geometric'
  | 'mixed_op'
  | 'fibonacci'
  | 'squares'
  | 'cubes'
  | 'triangular'
  | 'powers2'
  | 'powers3'
  | 'primes'
  | 'digit_sum'
  | 'factorial'
  | 'interwoven_num'
  | 'alpha_linear'
  | 'alpha_skip'
  | 'alpha_reverse'
  | 'interwoven_let'
  | 'real_world';

interface SequenceConfig {
  diff: number;
  mix: boolean;
  num: boolean;
  let: boolean;
  dur: number;
  count: number;
  qType: InputMode;
  opts: number;
  infinite: boolean;
}

interface SequenceQuestion {
  terms: string[];
  display: string;
  answer: string;
  explanation: string;
  category: PatternCategory;
  options: string[];
}

interface ReviewItem {
  terms: string[];
  display: string;
  user: string;
  answer: string;
  correct: boolean;
  skipped: boolean;
  explanation: string;
}

interface FeedbackState {
  userAnswer: string;
  correct: boolean;
  skipped: boolean;
  answer: string;
  explanation: string;
}

interface ReviewSummary {
  accuracy: number;
  correctCount: number;
  totalCount: number;
  history: ReviewItem[];
}

const DEFAULT_CONFIG: SequenceConfig = {
  diff: 1,
  mix: false,
  num: true,
  let: true,
  dur: 1,
  count: 20,
  qType: 'open',
  opts: 4,
  infinite: false,
};

const REAL_WORLD: Record<string, { seq: string[]; name: string }> = {
  planets: { seq: ['M', 'V', 'E', 'M', 'J', 'S', 'U', 'N'], name: 'Planets' },
  music: { seq: ['D', 'R', 'M', 'F', 'S', 'L', 'T'], name: 'Solfa Notes' },
  ordinals: { seq: ['F', 'S', 'T', 'F', 'F', 'S', 'S', 'E', 'N', 'T'], name: 'Ordinals' },
  days: { seq: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], name: 'Days' },
  months: {
    seq: ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'],
    name: 'Months',
  },
  rainbow: { seq: ['R', 'O', 'Y', 'G', 'B', 'I', 'V'], name: 'Rainbow Colors' },
};

const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53];

function numToChar(n: number): string {
  return String.fromCharCode(64 + n);
}

function loadInitialConfig(): SequenceConfig {
  const saved = readLocalJSON<Partial<SequenceConfig> | null>(CONFIG_STORAGE_KEY, null);
  if (!saved) return DEFAULT_CONFIG;
  return {
    diff: saved.diff ?? DEFAULT_CONFIG.diff,
    mix: saved.mix ?? DEFAULT_CONFIG.mix,
    num: saved.num ?? DEFAULT_CONFIG.num,
    let: saved.let === undefined ? true : Boolean(saved.let),
    dur: Number.isFinite(saved.dur)
      ? Math.min(15, Math.max(1, Number(saved.dur)))
      : DEFAULT_CONFIG.dur,
    count: Number.isFinite(saved.count)
      ? Math.min(50, Math.max(5, Number(saved.count)))
      : DEFAULT_CONFIG.count,
    qType: saved.qType === 'multi' ? 'multi' : 'open',
    opts: saved.opts ?? DEFAULT_CONFIG.opts,
    infinite: Boolean(saved.infinite),
  };
}

function buildOptions(answer: string, optionCount: number): string[] {
  const opts = [answer];
  const isNum = !Number.isNaN(Number(answer)) && answer.trim() !== '';
  let attempts = 0;

  while (opts.length < optionCount && attempts < 100) {
    attempts += 1;
    let fake: string;
    if (isNum) {
      const base = Number.parseInt(answer, 10);
      const offset = Math.floor(Math.random() * 20) - 10;
      fake = String(base + offset);
    } else {
      const code = answer.toUpperCase().charCodeAt(0) - 65; // 0..25
      const delta = Math.floor(Math.random() * 7) - 3;
      const wrapped = ((code + delta) % 26 + 26) % 26;
      fake = String.fromCharCode(65 + wrapped);
    }
    if (fake !== answer && !opts.includes(fake)) {
      opts.push(fake);
    }
  }

  // Fisher-Yates shuffle
  for (let i = opts.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [opts[i], opts[j]] = [opts[j], opts[i]];
  }
  return opts;
}

function generateSequence(useNum: boolean, useLet: boolean, optionCount: number): SequenceQuestion {
  const pool: GeneratorType[] = [];

  if (useNum) {
    pool.push(
      'arithmetic',
      'geometric',
      'fibonacci',
      'squares',
      'cubes',
      'triangular',
      'powers2',
      'powers3',
      'primes',
      'double_arithmetic',
      'alternating_arithmetic',
      'mixed_op',
      'digit_sum',
      'factorial',
      'interwoven_num'
    );
  }
  if (useLet) {
    pool.push('alpha_linear', 'alpha_skip', 'alpha_reverse', 'interwoven_let', 'real_world');
  }
  if (pool.length === 0) {
    pool.push('arithmetic');
  }

  const type = pool[Math.floor(Math.random() * pool.length)];
  let seq: Array<number | string> = [];
  let expl = '';
  let category: PatternCategory = 'number';

  switch (type) {
    case 'arithmetic': {
      const start = Math.floor(Math.random() * 20);
      const step = Math.floor(Math.random() * 8) + 1;
      for (let i = 0; i < 6; i += 1) seq.push(start + i * step);
      expl = `Add ${step} to previous term.`;
      break;
    }
    case 'double_arithmetic': {
      let curr = Math.floor(Math.random() * 10);
      for (let i = 0; i < 6; i += 1) {
        seq.push(curr);
        curr += i + 1;
      }
      expl = 'Difference increases by +1 each step (+1, +2, +3...).';
      break;
    }
    case 'alternating_arithmetic': {
      let curr = Math.floor(Math.random() * 20) + 10;
      for (let i = 0; i < 6; i += 1) {
        seq.push(curr);
        curr += i % 2 === 0 ? 3 : -1;
      }
      expl = 'Alternates between adding 3 and subtracting 1.';
      break;
    }
    case 'geometric': {
      const start = Math.floor(Math.random() * 4) + 1;
      const factor = Math.floor(Math.random() * 2) + 2;
      for (let i = 0; i < 6; i += 1) seq.push(start * Math.pow(factor, i));
      expl = `Multiply previous term by ${factor}.`;
      break;
    }
    case 'mixed_op': {
      let curr = Math.floor(Math.random() * 3) + 1;
      for (let i = 0; i < 6; i += 1) {
        seq.push(curr);
        curr = curr * 2 + 1;
      }
      expl = 'Multiply by 2, then add 1.';
      break;
    }
    case 'fibonacci': {
      let a = 1;
      let b = 1;
      seq = [1, 1];
      for (let i = 0; i < 4; i += 1) {
        const c = a + b;
        seq.push(c);
        a = b;
        b = c;
      }
      expl = 'Sum of the previous two numbers.';
      break;
    }
    case 'squares': {
      const s = Math.floor(Math.random() * 5) + 1;
      for (let i = 0; i < 6; i += 1) seq.push((s + i) ** 2);
      expl = 'Consecutive square numbers (n²).';
      break;
    }
    case 'cubes': {
      const s = Math.floor(Math.random() * 3) + 1;
      for (let i = 0; i < 6; i += 1) seq.push((s + i) ** 3);
      expl = 'Consecutive cube numbers (n³).';
      break;
    }
    case 'triangular': {
      for (let i = 1; i <= 6; i += 1) seq.push((i * (i + 1)) / 2);
      expl = 'Triangular numbers (n * (n+1) / 2).';
      break;
    }
    case 'powers2': {
      for (let i = 0; i < 6; i += 1) seq.push(Math.pow(2, i + 1));
      expl = 'Powers of 2 (2^n).';
      break;
    }
    case 'powers3': {
      for (let i = 0; i < 6; i += 1) seq.push(Math.pow(3, i));
      expl = 'Powers of 3 (3^n).';
      break;
    }
    case 'primes': {
      const s = Math.floor(Math.random() * (PRIMES.length - 6));
      seq = PRIMES.slice(s, s + 6);
      expl = 'Consecutive prime numbers.';
      break;
    }
    case 'digit_sum': {
      let curr = 11;
      seq = [curr];
      for (let i = 0; i < 5; i += 1) {
        const sum = curr
          .toString()
          .split('')
          .reduce((acc, digit) => acc + Number.parseInt(digit, 10), 0);
        curr += sum;
        seq.push(curr);
      }
      expl = 'Add the sum of the digits to the number itself.';
      break;
    }
    case 'factorial': {
      let f = 1;
      for (let i = 1; i <= 6; i += 1) {
        f *= i;
        seq.push(f);
      }
      expl = 'Factorials (n!).';
      break;
    }
    case 'interwoven_num': {
      let a = 5;
      let b = 20;
      for (let i = 0; i < 3; i += 1) {
        seq.push(a, b);
        a += 2;
        b += 3;
      }
      expl = 'Two sequences: 1st adds 2, 2nd adds 3.';
      break;
    }
    case 'alpha_linear': {
      category = 'letter';
      const s = Math.floor(Math.random() * 10) + 1;
      const st = Math.floor(Math.random() * 3) + 1;
      for (let i = 0; i < 6; i += 1) {
        seq.push(numToChar(((s + i * st - 1) % 26) + 1));
      }
      expl = `Alphabetical order stepping by ${st}.`;
      break;
    }
    case 'alpha_reverse': {
      category = 'letter';
      const s = 26 - Math.floor(Math.random() * 5);
      for (let i = 0; i < 6; i += 1) seq.push(numToChar(s - i));
      expl = 'Alphabet backwards (-1 step).';
      break;
    }
    case 'alpha_skip': {
      category = 'letter';
      let curr = 1;
      let skip = 2;
      for (let i = 0; i < 6; i += 1) {
        seq.push(numToChar(((curr - 1) % 26) + 1));
        curr += skip;
        skip += 1;
      }
      expl = 'Skip increases by 1 each time (A, C, F...).';
      break;
    }
    case 'interwoven_let': {
      category = 'letter';
      for (let i = 0; i < 3; i += 1) {
        seq.push(numToChar(1 + i));
        seq.push(numToChar(26 - i));
      }
      expl = '1st term goes A->Z, 2nd term goes Z->A.';
      break;
    }
    case 'real_world': {
      category = 'letter';
      const keys = Object.keys(REAL_WORLD);
      const k = keys[Math.floor(Math.random() * keys.length)];
      const data = REAL_WORLD[k];
      const s = Math.floor(Math.random() * (data.seq.length - 5));
      seq = data.seq.length < 6 ? [...data.seq] : data.seq.slice(s, s + 6);
      expl = `Sequence based on ${data.name}.`;
      break;
    }
  }

  const answer = String(seq.pop() ?? '');
  const terms = seq.map((item) => String(item));
  return {
    terms,
    display: terms.join(', '),
    answer,
    explanation: expl,
    category,
    options: buildOptions(answer, optionCount),
  };
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0');
  const secs = (safe % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

function formatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

export function SequenceLabPage() {
  const { user } = useAuth();
  const [config, setConfig] = useState<SequenceConfig>(loadInitialConfig);
  const [scores, setScores] = useState<GameScore[]>([]);
  const [loadingScores, setLoadingScores] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('dashboard');
  const [qIndex, setQIndex] = useState(1);
  const [correctCount, setCorrectCount] = useState(0);
  const [clockSeconds, setClockSeconds] = useState(0);
  const [currentQ, setCurrentQ] = useState<SequenceQuestion | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [review, setReview] = useState<ReviewSummary | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const autoAdvanceRef = useRef<number | null>(null);
  const historyRef = useRef<ReviewItem[]>([]);
  const correctRef = useRef<number>(0);
  const configRef = useRef<SequenceConfig>(config);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  const sessionEndedRef = useRef<boolean>(false);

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
      const data = await fetchGameScores('sequence-lab', user?.id ?? null);
      setScores(data);
    } finally {
      setLoadingScores(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadScores();
  }, [loadScores]);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (autoAdvanceRef.current !== null) {
      window.clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const finishSession = useCallback(async () => {
    if (sessionEndedRef.current) return;
    sessionEndedRef.current = true;
    clearTimers();

    const items = [...historyRef.current];
    const total = items.length;
    const correct = correctRef.current;
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;

    setFeedback(null);
    setReview({
      accuracy: acc,
      correctCount: correct,
      totalCount: total,
      history: items,
    });
    setView('review');

    if (total > 0) {
      const saved = await saveGameScore('sequence-lab', userIdRef.current, acc, total);
      setScores((prev) => [...prev, saved]);
    }
  }, [clearTimers]);

  const advanceToNextQuestion = useCallback(() => {
    if (autoAdvanceRef.current !== null) {
      window.clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
    const cfg = configRef.current;
    const answeredCount = historyRef.current.length;

    if (cfg.count !== 50 && answeredCount >= cfg.count) {
      finishSession();
      return;
    }

    setFeedback(null);
    setTypedInput('');
    setQIndex(answeredCount + 1);
    setCurrentQ(generateSequence(cfg.num, cfg.let, cfg.opts));

    if (cfg.qType === 'open') {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [finishSession]);

  const startSession = useCallback(() => {
    if (!config.num && !config.let) {
      setConfigError('Enable at least one pattern pool (Number or Letter) before training.');
      return;
    }
    setConfigError(null);
    clearTimers();
    sessionEndedRef.current = false;

    historyRef.current = [];
    correctRef.current = 0;

    setCorrectCount(0);
    setQIndex(1);
    setFeedback(null);
    setTypedInput('');
    setReview(null);
    setCurrentQ(generateSequence(config.num, config.let, config.opts));
    setView('playing');

    if (config.infinite) {
      let elapsed = 0;
      setClockSeconds(0);
      timerRef.current = window.setInterval(() => {
        elapsed += 1;
        setClockSeconds(elapsed);
      }, 1000);
    } else {
      let remaining = config.dur * 60;
      setClockSeconds(remaining);
      timerRef.current = window.setInterval(() => {
        remaining -= 1;
        setClockSeconds(remaining);
        if (remaining <= 0) {
          finishSession();
        }
      }, 1000);
    }

    if (config.qType === 'open') {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
    }
  }, [clearTimers, config, finishSession]);

  const evaluateAnswer = useCallback(
    (rawVal: string, skipped = false) => {
      if (!currentQ || feedback || sessionEndedRef.current) return;

      const normalized = rawVal.trim().toUpperCase();
      const target = currentQ.answer.trim().toUpperCase();
      const isCorrect = !skipped && normalized === target;

      if (isCorrect) {
        correctRef.current += 1;
        setCorrectCount(correctRef.current);
      }

      historyRef.current.push({
        terms: currentQ.terms,
        display: currentQ.display,
        user: skipped ? 'Skipped' : rawVal.trim() || '—',
        answer: currentQ.answer,
        correct: isCorrect,
        skipped,
        explanation: currentQ.explanation,
      });

      setFeedback({
        userAnswer: skipped ? 'Skipped' : rawVal.trim() || '—',
        correct: isCorrect,
        skipped,
        answer: currentQ.answer,
        explanation: currentQ.explanation,
      });

      if (isCorrect) {
        autoAdvanceRef.current = window.setTimeout(() => {
          advanceToNextQuestion();
        }, 520);
      }
    },
    [advanceToNextQuestion, currentQ, feedback]
  );

  const handleExit = useCallback(() => {
    clearTimers();
    sessionEndedRef.current = true;
    setFeedback(null);
    setView('dashboard');
  }, [clearTimers]);

  // Global keyboard shortcuts during active training
  useEffect(() => {
    if (view !== 'playing') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (feedback) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          advanceToNextQuestion();
        }
        return;
      }

      if (config.qType === 'multi' && currentQ) {
        const idx = ['1', '2', '3', '4'].indexOf(e.key);
        if (idx !== -1 && idx < currentQ.options.length) {
          e.preventDefault();
          evaluateAnswer(currentQ.options[idx], false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advanceToNextQuestion, config.qType, currentQ, evaluateAnswer, feedback, view]);

  const handleClearLocal = () => {
    if (!window.confirm('Clear local Sequence Lab history on this device?')) return;
    clearLocalGameScores('sequence-lab');
    setScores([]);
  };

  const stats = useMemo(() => {
    if (scores.length === 0) {
      return { highestAcc: 0, avgAcc: 0, totalAttempts: 0 };
    }
    const highestAcc = Math.max(...scores.map((s) => s.score));
    const avgAcc = Math.round(
      scores.reduce((sum, s) => sum + s.score, 0) / scores.length
    );
    return {
      highestAcc,
      avgAcc,
      totalAttempts: scores.length,
    };
  }, [scores]);

  const chartData = useMemo(() => {
    return scores.slice(-25).map((s, idx) => ({
      idx: `#${scores.length - Math.min(scores.length, 25) + idx + 1}`,
      date: formatDateShort(s.played_at),
      acc: Math.round(s.score),
      count: Math.round(s.speed),
    }));
  }, [scores]);

  const recentSessions = useMemo(() => [...scores].reverse(), [scores]);

  const answeredSoFar = historyRef.current.length;
  const liveAcc = answeredSoFar > 0 ? Math.round((correctCount / answeredSoFar) * 100) : 100;

  return (
    <div className="mx-auto w-full max-w-7xl">
      {view === 'dashboard' && (
        <>
          <PageHeader
            backTo="/"
            backLabel="Hub"
            badge="SEQ-04 · PATTERN RECOGNITION"
            badgeTone="rose"
            title="Sequence"
            accentWord="Lab"
            accentColor="text-rose-400"
            subtitle="Universal numerical & alphabetical series generator covering primes, Fibonacci, mixed ops, ciphers, and real-world sequences."
            actions={
              <div className="flex items-center gap-2">
                {user ? (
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
                )}
              </div>
            }
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Configuration Panel */}
            <div className="lg:col-span-5">
              <Panel accent="rose" className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-400">
                      <Binary className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold tracking-wide text-slate-100">
                        Universal Pattern Pool
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        20 distinct numeric &amp; letter sequence engines
                      </p>
                    </div>
                  </div>
                  <Badge tone="rose">V3.0</Badge>
                </div>

                {/* Pattern Pool Toggles */}
                <div className="space-y-3 rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
                  <label className="flex cursor-pointer items-center justify-between gap-3 select-none">
                    <div>
                      <span className="block text-xs font-semibold text-slate-200">
                        Number Patterns
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Arithmetic, Geometric, Primes, Fib, Squares, Mixed Ops, Interwoven
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.num}
                      onChange={(e) => {
                        setConfigError(null);
                        setConfig((p) => ({ ...p, num: e.target.checked }));
                      }}
                      className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 accent-rose-500"
                    />
                  </label>

                  <div className="h-px bg-slate-800/80" />

                  <label className="flex cursor-pointer items-center justify-between gap-3 select-none">
                    <div>
                      <span className="block text-xs font-semibold text-slate-200">
                        Letter Patterns
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Alpha Steps, Skips, Reverse, Interwoven, Real-World Series
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.let}
                      onChange={(e) => {
                        setConfigError(null);
                        setConfig((p) => ({ ...p, let: e.target.checked }));
                      }}
                      className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 accent-rose-500"
                    />
                  </label>
                </div>

                {/* Duration & Count Sliders */}
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-800/90 bg-slate-950/60 p-4 sm:grid-cols-2">
                  <div
                    className={cn(
                      'transition-opacity',
                      config.infinite && 'pointer-events-none opacity-40'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        Duration
                      </span>
                      <span className="font-mono text-xs font-bold text-rose-400">
                        {config.dur}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={15}
                      step={1}
                      value={config.dur}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, dur: Number(e.target.value) }))
                      }
                      className="terminal-range w-full"
                    />
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        Questions
                      </span>
                      <span className="font-mono text-xs font-bold text-rose-400">
                        {config.count === 50 ? '∞' : config.count}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={50}
                      step={5}
                      value={config.count}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, count: Number(e.target.value) }))
                      }
                      className="terminal-range w-full"
                    />
                  </div>
                </div>

                {/* No Time Limit */}
                <button
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, infinite: !p.infinite }))}
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all cursor-pointer',
                    config.infinite
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  )}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em]">
                    <InfinityIcon className="h-4 w-4" />
                    No Time Limit
                  </span>
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      config.infinite
                        ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                        : 'bg-slate-700'
                    )}
                  />
                </button>

                {/* Input Mode Segmented Control */}
                <div>
                  <span className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Input Mode
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, qType: 'open' }))}
                      className={cn(
                        'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all cursor-pointer',
                        config.qType === 'open'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      )}
                    >
                      <Keyboard className="h-3.5 w-3.5" />
                      Type Answer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, qType: 'multi' }))}
                      className={cn(
                        'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all cursor-pointer',
                        config.qType === 'multi'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      )}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Multiple Choice
                    </button>
                  </div>
                </div>

                {configError && (
                  <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {configError}
                  </div>
                )}

                <Button
                  variant="danger"
                  size="lg"
                  onClick={startSession}
                  className="w-full py-3.5 text-sm uppercase tracking-[0.14em]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Start Training
                </Button>
              </Panel>
            </div>

            {/* KPIs, Trend Chart & Recent Sessions */}
            <div className="space-y-6 lg:col-span-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <MetricTile
                  label="Highest Accuracy"
                  value={loadingScores ? '—' : `${stats.highestAcc}%`}
                  tone="rose"
                />
                <MetricTile
                  label="Avg Accuracy"
                  value={loadingScores ? '—' : `${stats.avgAcc}%`}
                  tone="sky"
                />
                <MetricTile
                  label="Total Attempts"
                  value={loadingScores ? '—' : stats.totalAttempts}
                  sublabel="runs"
                  tone="emerald"
                />
              </div>

              <Panel className="flex flex-col">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                      <Activity className="h-4 w-4 text-rose-400" />
                      Accuracy Trend
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Percentage accuracy across recent training sessions
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">0 – 100%</span>
                </div>

                <div className="h-[240px] w-full">
                  {chartData.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 text-center">
                      <Sparkles className="mb-2 h-6 w-6 text-slate-600" />
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                        No Sessions Yet
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Complete a pattern drill to visualize accuracy trends.
                      </p>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartData}
                        margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="seqAccGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0} />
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
                          domain={[0, 100]}
                          stroke="#f43f5e"
                          tick={{ fill: '#fb7185', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                          unit="%"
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
                          formatter={(value: number) => [`${value}%`, 'Accuracy']}
                        />
                        <Area
                          type="monotone"
                          dataKey="acc"
                          name="Accuracy"
                          stroke="#f43f5e"
                          strokeWidth={2.5}
                          fill="url(#seqAccGrad)"
                          dot={{ r: 3.5, fill: '#f43f5e', strokeWidth: 0 }}
                          activeDot={{ r: 5, fill: '#fda4af' }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Panel>

              {/* Recent Sessions List */}
              <Panel>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                    Recent Sessions
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    {recentSessions.length} recorded
                  </span>
                </div>

                {recentSessions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No completed sessions recorded yet.
                  </p>
                ) : (
                  <div className="grid max-h-56 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {recentSessions.map((entry, idx) => (
                      <div
                        key={entry.id ?? `${entry.played_at}-${idx}`}
                        className="flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-950/60 px-4 py-3"
                      >
                        <div>
                          <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                            {formatDateShort(entry.played_at)}
                          </span>
                          <span
                            className={cn(
                              'font-mono text-xl font-extrabold tabular-nums',
                              entry.score >= 80
                                ? 'text-emerald-400'
                                : entry.score >= 50
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            )}
                          >
                            {Math.round(entry.score)}%
                          </span>
                          <span className="ml-1.5 text-[10px] font-semibold uppercase text-slate-500">
                            acc
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                            Questions
                          </span>
                          <span className="font-mono text-sm font-bold text-slate-200 tabular-nums">
                            {Math.round(entry.speed)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          </div>
        </>
      )}

      {/* Full-Focus Active Training View */}
      {view === 'playing' && currentQ && (
        <div className="mx-auto max-w-4xl py-4">
          {/* HUD Bar */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0c121e] px-4 py-3">
            <div className="flex items-center gap-3">
              <Badge tone="rose">
                Q {qIndex} / {config.count === 50 ? '∞' : config.count}
              </Badge>
              <Badge tone={currentQ.category === 'number' ? 'sky' : 'violet'}>
                {currentQ.category === 'number' ? 'NUMERIC' : 'LETTER'}
              </Badge>
              {answeredSoFar > 0 && (
                <span className="hidden font-mono text-xs text-slate-400 sm:inline">
                  Acc:{' '}
                  <span className="font-bold text-slate-200 tabular-nums">{liveAcc}%</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5 font-mono text-base font-bold text-slate-100 tabular-nums">
                <Clock className="h-4 w-4 text-rose-400" />
                <span
                  className={cn(
                    !config.infinite && clockSeconds <= 15 && 'text-rose-400'
                  )}
                >
                  {formatClock(clockSeconds)}
                </span>
              </div>
              {answeredSoFar > 0 && (
                <Button variant="secondary" size="sm" onClick={finishSession}>
                  <Flag className="h-3.5 w-3.5" />
                  Finish
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={handleExit}>
                <X className="h-4 w-4" />
                Exit
              </Button>
            </div>
          </div>

          <Panel accent="rose" className="p-6 sm:p-10">
            {/* Sequence Tiles */}
            <div className="mb-10 flex flex-wrap items-center justify-center gap-2.5 sm:gap-4">
              {currentQ.terms.map((term, i) => (
                <div
                  key={`${term}-${i}`}
                  className="flex min-w-[3.75rem] items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/90 px-4 py-4 font-mono text-2xl font-extrabold text-slate-100 shadow-inner tabular-nums sm:min-w-[5rem] sm:px-5 sm:py-5 sm:text-4xl"
                >
                  {term}
                </div>
              ))}

              {/* Target '?' Tile */}
              <div
                className={cn(
                  'flex min-w-[3.75rem] items-center justify-center rounded-xl border-2 px-4 py-4 font-mono text-2xl font-extrabold tabular-nums transition-all sm:min-w-[5rem] sm:px-5 sm:py-5 sm:text-4xl',
                  feedback
                    ? feedback.correct
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.25)]'
                      : 'border-rose-500 bg-rose-500/15 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.25)]'
                    : 'border-dashed border-rose-500/70 bg-rose-500/10 text-rose-400'
                )}
              >
                {feedback ? feedback.answer : '?'}
              </div>
            </div>

            {/* Answer Controls */}
            {config.qType === 'open' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (feedback) {
                    advanceToNextQuestion();
                  } else if (typedInput.trim() !== '') {
                    evaluateAnswer(typedInput, false);
                  }
                }}
                className="mx-auto max-w-xs"
              >
                <input
                  ref={inputRef}
                  type="text"
                  autoComplete="off"
                  autoFocus
                  disabled={Boolean(feedback)}
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="?"
                  className="w-full border-b-2 border-slate-700 bg-transparent py-3 text-center font-mono text-4xl font-extrabold uppercase text-slate-50 placeholder-slate-800 outline-none transition-colors focus:border-rose-500 disabled:opacity-60 sm:text-5xl"
                />
                <p className="mt-3 text-center font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">
                  Press Enter to Submit
                </p>
              </form>
            ) : (
              <div className="mx-auto grid max-w-xl grid-cols-2 gap-3 sm:gap-4">
                {currentQ.options.map((opt, idx) => {
                  const isCorrectOpt = opt === currentQ.answer;
                  const isChosenWrong =
                    feedback && !feedback.correct && feedback.userAnswer === opt;
                  return (
                    <button
                      key={`${opt}-${idx}`}
                      type="button"
                      disabled={Boolean(feedback)}
                      onClick={() => evaluateAnswer(opt, false)}
                      className={cn(
                        'group relative flex items-center justify-center rounded-xl border px-4 py-4 font-mono text-2xl font-bold transition-all cursor-pointer disabled:cursor-default',
                        !feedback &&
                          'border-slate-700/90 bg-slate-900/90 text-slate-100 hover:border-rose-500/60 hover:bg-slate-800 active:scale-[0.98]',
                        feedback &&
                          isCorrectOpt &&
                          'border-emerald-500/80 bg-emerald-500/15 text-emerald-300',
                        feedback &&
                          isChosenWrong &&
                          'border-rose-500/80 bg-rose-500/15 text-rose-300',
                        feedback &&
                          !isCorrectOpt &&
                          !isChosenWrong &&
                          'border-slate-800 bg-slate-950/60 text-slate-600'
                      )}
                    >
                      <span className="absolute left-3 top-2.5 rounded border border-slate-700/80 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 group-hover:border-rose-500/40 group-hover:text-rose-400">
                        {idx + 1}
                      </span>
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Instant Feedback & Pattern Rule */}
            {feedback && (
              <div
                className={cn(
                  'mt-8 rounded-xl border p-4 transition-all',
                  feedback.correct
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : 'border-rose-500/35 bg-rose-500/10'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {feedback.correct ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-400" />
                      )}
                      <span
                        className={cn(
                          'text-xs font-bold uppercase tracking-[0.14em]',
                          feedback.correct ? 'text-emerald-300' : 'text-rose-300'
                        )}
                      >
                        {feedback.correct
                          ? 'Correct'
                          : feedback.skipped
                            ? `Skipped — Answer: ${feedback.answer}`
                            : `Incorrect (You entered ${feedback.userAnswer}) — Answer: ${feedback.answer}`}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-slate-300">
                      Rule: <span className="text-sky-300">{feedback.explanation}</span>
                    </p>
                  </div>

                  {!feedback.correct && (
                    <Button variant="primary" size="sm" onClick={advanceToNextQuestion}>
                      Next [Enter]
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Footer Controls */}
            {!feedback && (
              <div className="mt-8 flex items-center justify-center gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => evaluateAnswer('', true)}
                >
                  <SkipForward className="h-3.5 w-3.5 text-amber-400" />
                  Skip
                </Button>
              </div>
            )}
          </Panel>

          <p className="mt-4 text-center font-mono text-[11px] text-slate-500">
            {config.qType === 'multi'
              ? 'Press keys 1–4 to answer · Enter to advance after rule review'
              : 'Type answer and press Enter · Review pattern rules on misses'}
          </p>
        </div>
      )}

      {/* Match Review Summary View */}
      {view === 'review' && review && (
        <div className="mx-auto max-w-4xl py-4">
          <Panel accent={review.accuracy >= 80 ? 'emerald' : 'rose'} className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
              <div>
                <Badge tone="rose" className="mb-2">
                  MATCH REVIEW
                </Badge>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-50">
                  Pattern Drill Breakdown
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {review.correctCount} / {review.totalCount} correct · Saved to{' '}
                  {user ? 'Cloud Sync' : 'Local Storage'}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <Button variant="secondary" onClick={() => setView('dashboard')}>
                  Dashboard
                </Button>
                <Button variant="danger" onClick={startSession}>
                  <RotateCcw className="h-4 w-4" />
                  Train Again
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <MetricTile
                label="Accuracy"
                value={`${review.accuracy}%`}
                tone={review.accuracy >= 80 ? 'emerald' : 'rose'}
              />
              <MetricTile
                label="Correct"
                value={review.correctCount}
                sublabel={`/ ${review.totalCount}`}
                tone="sky"
              />
              <MetricTile
                label="Missed / Skipped"
                value={review.totalCount - review.correctCount}
                tone="amber"
              />
            </div>

            <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
              {review.history.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No questions were answered in this session.
                </p>
              ) : (
                review.history.map((item, idx) => (
                  <div
                    key={`${item.display}-${idx}`}
                    className={cn(
                      'rounded-xl border bg-slate-950/70 p-4',
                      item.correct ? 'border-emerald-500/25' : 'border-rose-500/30'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold uppercase text-slate-500">
                        Q{idx + 1}
                      </span>
                      <Badge
                        tone={
                          item.correct ? 'emerald' : item.skipped ? 'amber' : 'rose'
                        }
                      >
                        {item.correct
                          ? 'Correct'
                          : item.skipped
                            ? 'Skipped'
                            : 'Incorrect'}
                      </Badge>
                    </div>

                    <div className="mb-2 font-mono text-lg font-bold tracking-wide text-slate-100">
                      {item.display},{' '}
                      <span className="text-sky-400">{item.answer}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">
                        Your Answer:{' '}
                        <span
                          className={cn(
                            'font-mono font-bold',
                            item.correct ? 'text-emerald-400' : 'text-rose-400'
                          )}
                        >
                          {item.user}
                        </span>
                      </span>
                    </div>

                    <div className="mt-2.5 border-t border-slate-800/80 pt-2 font-mono text-xs text-sky-300/90">
                      Logic: {item.explanation}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
