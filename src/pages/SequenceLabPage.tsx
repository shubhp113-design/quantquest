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
      setConfigError('Enable at least one pattern pool (Number or Letter) before starting.');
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
            backLabel="Overview"
            badge="Pattern recognition"
            badgeTone="rose"
            title="Sequence"
            accentWord="Lab"
            accentColor="text-[var(--tone-rose)]"
            subtitle="Universal numerical & alphabetical series generator covering primes, Fibonacci, mixed ops, ciphers, and real-world sequences."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {user ? (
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
                        className="min-h-[40px]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Reset local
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
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)] text-[var(--tone-rose)] shrink-0">
                    <Binary className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                      Pattern configuration
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      20 numeric &amp; letter sequence engines
                    </p>
                  </div>
                </div>

                {/* Pattern Pool Toggles */}
                <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                  <label className="flex cursor-pointer items-center justify-between gap-3 select-none min-h-[44px]">
                    <div>
                      <span className="block text-xs font-medium text-[var(--text-primary)]">
                        Number patterns
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Arithmetic, geometric, primes, Fibonacci, squares, mixed ops
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.num}
                      onChange={(e) => {
                        setConfigError(null);
                        setConfig((p) => ({ ...p, num: e.target.checked }));
                      }}
                      className="h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--tone-rose)]"
                    />
                  </label>

                  <div className="h-px bg-[var(--border-subtle)]" />

                  <label className="flex cursor-pointer items-center justify-between gap-3 select-none min-h-[44px]">
                    <div>
                      <span className="block text-xs font-medium text-[var(--text-primary)]">
                        Letter patterns
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Alphabet steps, skips, reverse, interwoven, real-world series
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.let}
                      onChange={(e) => {
                        setConfigError(null);
                        setConfig((p) => ({ ...p, let: e.target.checked }));
                      }}
                      className="h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--tone-rose)]"
                    />
                  </label>
                </div>

                {/* Duration & Count Sliders */}
                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4 sm:grid-cols-2">
                  <div
                    className={cn(
                      'transition-opacity',
                      config.infinite && 'pointer-events-none opacity-40'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Duration
                      </span>
                      <span className="font-mono text-xs font-semibold text-[var(--tone-rose)]">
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
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Questions
                      </span>
                      <span className="font-mono text-xs font-semibold text-[var(--tone-rose)]">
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
                    'min-h-[48px] flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all cursor-pointer',
                    config.infinite
                      ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  )}
                >
                  <span className="flex items-center gap-2 text-xs font-medium">
                    <InfinityIcon className="h-4 w-4" />
                    No time limit
                  </span>
                  <span
                    className={cn(
                      'h-2.5 w-2.5 rounded-full',
                      config.infinite ? 'bg-[var(--tone-amber)]' : 'bg-[var(--border-strong)]'
                    )}
                  />
                </button>

                {/* Input Mode Segmented Control */}
                <div>
                  <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">
                    Input mode
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, qType: 'open' }))}
                      className={cn(
                        'min-h-[44px] flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all cursor-pointer',
                        config.qType === 'open'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      <Keyboard className="h-3.5 w-3.5" />
                      Type answer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, qType: 'multi' }))}
                      className={cn(
                        'min-h-[44px] flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all cursor-pointer',
                        config.qType === 'multi'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Multiple choice
                    </button>
                  </div>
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
                  Start training
                </Button>
              </Panel>
            </div>

            {/* KPIs, Trend Chart & Recent Sessions */}
            <div className="space-y-6 lg:col-span-7">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <MetricTile
                  label="Highest accuracy"
                  value={loadingScores ? '—' : `${stats.highestAcc}%`}
                  tone="rose"
                />
                <MetricTile
                  label="Average accuracy"
                  value={loadingScores ? '—' : `${stats.avgAcc}%`}
                  tone="sky"
                />
                <MetricTile
                  label="Total attempts"
                  value={loadingScores ? '—' : stats.totalAttempts}
                  sublabel="runs"
                  tone="emerald"
                />
              </div>

              <Panel className="flex flex-col">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                      <Activity className="h-4 w-4 text-[var(--tone-rose)]" />
                      Accuracy trend
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Percentage accuracy across recent training sessions
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[var(--text-muted)] shrink-0">
                    0 – 100%
                  </span>
                </div>

                <div className="h-[240px] w-full">
                  {chartData.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 text-center">
                      <Sparkles className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
                      <p className="text-xs font-medium text-[var(--text-secondary)]">
                        No sessions yet
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Complete a pattern drill to plot accuracy trends.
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
                            <stop offset="5%" stopColor="var(--tone-rose)" stopOpacity={0.32} />
                            <stop offset="95%" stopColor="var(--tone-rose)" stopOpacity={0.0} />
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
                          domain={[0, 100]}
                          stroke="var(--tone-rose)"
                          tick={{ fill: 'var(--tone-rose)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                          unit="%"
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
                          formatter={(value: number) => [`${value}%`, 'Accuracy']}
                        />
                        <Area
                          type="monotone"
                          dataKey="acc"
                          name="Accuracy"
                          stroke="var(--tone-rose)"
                          strokeWidth={2.5}
                          fill="url(#seqAccGrad)"
                          dot={{ r: 3.5, fill: 'var(--tone-rose)', strokeWidth: 0 }}
                          activeDot={{ r: 5, fill: 'var(--tone-rose)' }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Panel>

              {/* Recent Sessions List */}
              <Panel>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Recent sessions
                  </h3>
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    {recentSessions.length} recorded
                  </span>
                </div>

                {recentSessions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                    No completed sessions recorded yet.
                  </p>
                ) : (
                  <div className="grid max-h-56 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {recentSessions.map((entry, idx) => (
                      <div
                        key={entry.id ?? `${entry.played_at}-${idx}`}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3"
                      >
                        <div>
                          <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                            {formatDateShort(entry.played_at)}
                          </span>
                          <span
                            className={cn(
                              'font-mono text-xl font-bold tabular-nums',
                              entry.score >= 80
                                ? 'text-[var(--tone-emerald)]'
                                : entry.score >= 50
                                  ? 'text-[var(--tone-amber)]'
                                  : 'text-[var(--tone-rose)]'
                            )}
                          >
                            {Math.round(entry.score)}%
                          </span>
                          <span className="ml-1.5 text-xs text-[var(--text-muted)]">acc</span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[11px] font-medium text-[var(--text-muted)]">
                            Questions
                          </span>
                          <span className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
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
        <div className="mx-auto max-w-4xl py-2 sm:py-4">
          {/* HUD Bar */}
          <div className="mb-4 sm:mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <Badge tone="rose">
                Q {qIndex} / {config.count === 50 ? '∞' : config.count}
              </Badge>
              <Badge tone={currentQ.category === 'number' ? 'sky' : 'violet'}>
                {currentQ.category === 'number' ? 'Numeric' : 'Letter'}
              </Badge>
              {answeredSoFar > 0 && (
                <span className="hidden font-mono text-xs text-[var(--text-secondary)] sm:inline">
                  Acc:{' '}
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {liveAcc}%
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-3.5">
              <div className="flex items-center gap-1.5 font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                <Clock className="h-4 w-4 text-[var(--tone-rose)]" />
                <span
                  className={cn(
                    !config.infinite && clockSeconds <= 15 && 'text-[var(--tone-rose)]'
                  )}
                >
                  {formatClock(clockSeconds)}
                </span>
              </div>
              {answeredSoFar > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={finishSession}
                  className="min-h-[40px]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Finish
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={handleExit} className="min-h-[40px]">
                <X className="h-4 w-4" />
                Exit
              </Button>
            </div>
          </div>

          <Panel accent="rose" className="p-5 sm:p-10">
            {/* Sequence Tiles */}
            <div className="mb-8 sm:mb-10 flex flex-wrap items-center justify-center gap-2 sm:gap-4">
              {currentQ.terms.map((term, i) => (
                <div
                  key={`${term}-${i}`}
                  className="flex min-w-[3.25rem] items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 py-3 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums sm:min-w-[5rem] sm:px-5 sm:py-5 sm:text-4xl"
                >
                  {term}
                </div>
              ))}

              {/* Target '?' Tile */}
              <div
                className={cn(
                  'flex min-w-[3.25rem] items-center justify-center rounded-xl border-2 px-3 py-3 font-mono text-xl font-bold tabular-nums transition-all sm:min-w-[5rem] sm:px-5 sm:py-5 sm:text-4xl',
                  feedback
                    ? feedback.correct
                      ? 'border-[var(--tone-emerald)] bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)]'
                      : 'border-[var(--tone-rose)] bg-[var(--tone-rose-soft)] text-[var(--tone-rose)]'
                    : 'border-dashed border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)] text-[var(--tone-rose)]'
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
                className="mx-auto max-w-sm space-y-4"
              >
                <input
                  ref={inputRef}
                  type="text"
                  inputMode={currentQ.category === 'number' ? 'numeric' : 'text'}
                  autoComplete="off"
                  autoFocus
                  disabled={Boolean(feedback)}
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="?"
                  className="w-full border-b-2 border-[var(--border-strong)] bg-transparent py-2.5 text-center font-mono text-4xl font-bold uppercase text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)] disabled:opacity-60 sm:text-5xl"
                />
                {!feedback && (
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={!typedInput.trim()}
                    className="w-full min-h-[48px]"
                  >
                    Submit answer
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
                <p className="hidden sm:block text-center font-mono text-xs text-[var(--text-muted)]">
                  Press Enter to submit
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
                        'group relative min-h-[56px] sm:min-h-[64px] flex items-center justify-center rounded-2xl border px-4 py-4 font-mono text-2xl font-semibold transition-all cursor-pointer disabled:cursor-default',
                        !feedback &&
                          'glass-pill text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:bg-[var(--bg-surface-hover)] active:scale-[0.98]',
                        feedback &&
                          isCorrectOpt &&
                          'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)]',
                        feedback &&
                          isChosenWrong &&
                          'border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)] text-[var(--tone-rose)]',
                        feedback &&
                          !isCorrectOpt &&
                          !isChosenWrong &&
                          'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] opacity-60'
                      )}
                    >
                      <span className="hidden sm:inline-flex absolute left-3 top-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)] group-hover:border-[var(--accent-border)] group-hover:text-[var(--accent)]">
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
                  'mt-7 rounded-2xl border p-4 transition-all',
                  feedback.correct
                    ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)]'
                    : 'border-[var(--tone-rose-border)] bg-[var(--tone-rose-soft)]'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {feedback.correct ? (
                        <CheckCircle2 className="h-4 w-4 text-[var(--tone-emerald)] shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-[var(--tone-rose)] shrink-0" />
                      )}
                      <span
                        className={cn(
                          'text-xs font-semibold',
                          feedback.correct
                            ? 'text-[var(--tone-emerald)]'
                            : 'text-[var(--tone-rose)]'
                        )}
                      >
                        {feedback.correct
                          ? 'Correct'
                          : feedback.skipped
                            ? `Skipped — answer: ${feedback.answer}`
                            : `Incorrect (you entered ${feedback.userAnswer}) — answer: ${feedback.answer}`}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[var(--text-primary)]">
                      Rule: <span className="text-[var(--tone-sky)]">{feedback.explanation}</span>
                    </p>
                  </div>

                  {!feedback.correct && (
                    <Button
                      variant="primary"
                      size="md"
                      onClick={advanceToNextQuestion}
                      className="min-h-[44px]"
                    >
                      Next <span className="hidden sm:inline">[Enter]</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Footer Controls */}
            {!feedback && (
              <div className="mt-6 sm:mt-8 flex items-center justify-center gap-3">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => evaluateAnswer('', true)}
                  className="min-h-[44px]"
                >
                  <SkipForward className="h-3.5 w-3.5 text-[var(--tone-amber)]" />
                  Skip
                </Button>
              </div>
            )}
          </Panel>

          <p className="hidden sm:block mt-4 text-center font-mono text-xs text-[var(--text-muted)]">
            {config.qType === 'multi'
              ? 'Press keys 1–4 to answer · Enter to advance after rule review'
              : 'Type answer and press Enter · Review pattern rules on misses'}
          </p>
        </div>
      )}

      {/* Match Review Summary View */}
      {view === 'review' && review && (
        <div className="mx-auto max-w-4xl py-2 sm:py-4">
          <Panel accent={review.accuracy >= 80 ? 'emerald' : 'rose'} className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
              <div>
                <Badge tone="rose" className="mb-2">
                  Session review
                </Badge>
                <h2 className="font-editorial text-2xl sm:text-3xl font-medium tracking-tight text-[var(--text-primary)]">
                  Pattern drill breakdown
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
                  {review.correctCount} / {review.totalCount} correct · Saved to{' '}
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
                  Train again
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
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
                label="Missed / skipped"
                value={review.totalCount - review.correctCount}
                tone="amber"
              />
            </div>

            <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
              {review.history.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No questions were answered in this session.
                </p>
              ) : (
                review.history.map((item, idx) => (
                  <div
                    key={`${item.display}-${idx}`}
                    className={cn(
                      'rounded-2xl border bg-[var(--bg-inset)] p-4',
                      item.correct
                        ? 'border-[var(--tone-emerald-border)]'
                        : 'border-[var(--tone-rose-border)]'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-xs font-medium text-[var(--text-muted)]">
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

                    <div className="mb-2 font-mono text-base sm:text-lg font-semibold tracking-wide text-[var(--text-primary)]">
                      {item.display},{' '}
                      <span className="text-[var(--accent)]">{item.answer}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Your answer:{' '}
                        <span
                          className={cn(
                            'font-mono font-semibold',
                            item.correct
                              ? 'text-[var(--tone-emerald)]'
                              : 'text-[var(--tone-rose)]'
                          )}
                        >
                          {item.user}
                        </span>
                      </span>
                    </div>

                    <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 font-mono text-xs text-[var(--tone-sky)]">
                      Rule: {item.explanation}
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
