import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  Delete,
  CornerDownLeft,
  RotateCcw,
  ShieldAlert,
  Play,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Trophy,
  History,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { GameShell, Panel, Badge, Button, MetricTile } from '@/components/ui/Primitives';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { cn } from '@/lib/cn';

type PracticeMode = 'repeat' | 'reverse' | 'sort';
type StartMode = PracticeMode | 'combined';
type ViewPhase = 'dashboard' | 'playing' | 'interstitial' | 'summary';

interface PincodeLog {
  id: number;
  date: string;
  mode: string;
  score: number;
  isExam: boolean;
}

interface RoundConfig {
  mode: PracticeMode;
  label: string;
  shortLabel: string;
  desc: string;
}

const MEM_LOGS_KEY = 'mem_logs';
const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

const ROUND_CONFIG: Record<1 | 2 | 3, RoundConfig> = {
  1: {
    mode: 'repeat',
    label: 'DIRECT ENTRY',
    shortLabel: 'Direct',
    desc: 'Type the digits in the exact order shown. Example: 12345 → 12345',
  },
  2: {
    mode: 'reverse',
    label: 'REVERSE ENTRY',
    shortLabel: 'Reverse',
    desc: 'Input the sequence backwards. Example: 12345 → 54321',
  },
  3: {
    mode: 'sort',
    label: 'SORTED ENTRY',
    shortLabel: 'Sorted',
    desc: 'Reorder digits lowest to highest. Example: 31524 → 12345',
  },
};

function updateZapnPB(score: number) {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  if (typeof existing.pincode !== 'number' || score > existing.pincode) {
    writeLocalJSON(ZAPN_PB_KEY, { ...existing, pincode: score });
  }
}

function PincodeChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: { mode?: string } }>;
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-xs font-mono">
      <div className="text-[var(--text-muted)] mb-0.5">
        Session {label}
        {item?.payload?.mode ? ` · ${item.payload.mode}` : ''}
      </div>
      <div className="font-semibold text-[var(--tone-rose)]">{item?.value} pts</div>
    </div>
  );
}

export function PincodeGamePage() {
  const [logs, setLogs] = useState<PincodeLog[]>(() =>
    readLocalJSON<PincodeLog[]>(MEM_LOGS_KEY, [])
  );
  const [phase, setPhase] = useState<ViewPhase>('dashboard');
  const [isCombined, setIsCombined] = useState(false);
  const [activeMode, setActiveMode] = useState<PracticeMode>('repeat');
  const [round, setRound] = useState<1 | 2 | 3>(1);
  const [score, setScore] = useState(0);
  const [seqLength, setSeqLength] = useState(5);
  const [timeLeft, setTimeLeft] = useState(60);

  const [currentSeq, setCurrentSeq] = useState<number[]>([]);
  const [inputSeq, setInputSeq] = useState<number[]>([]);
  const [isDisplaying, setIsDisplaying] = useState(false);
  const [flashedDigit, setFlashedDigit] = useState<{ val: number; key: number } | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'correct' | 'wrong';
    target: string;
  } | null>(null);
  const [lastSummary, setLastSummary] = useState<{
    modeLabel: string;
    score: number;
    maxLen: number;
    correctCount: number;
    totalCount: number;
    isExam: boolean;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Refs for async sequence cancellation and latest state access
  const seqRunIdRef = useRef(0);
  const timeoutsRef = useRef<number[]>([]);
  const timerIntervalRef = useRef<number | null>(null);
  const scoreRef = useRef(0);
  const seqLengthRef = useRef(5);
  const activeModeRef = useRef<PracticeMode>('repeat');
  const roundRef = useRef<1 | 2 | 3>(1);
  const isCombinedRef = useRef(false);
  const maxLenRef = useRef(5);
  const correctCountRef = useRef(0);
  const totalCountRef = useRef(0);

  const clearScheduled = useCallback(() => {
    seqRunIdRef.current += 1;
    for (const id of timeoutsRef.current) {
      window.clearTimeout(id);
    }
    timeoutsRef.current = [];
  }, []);

  const clearRoundTimer = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current = timeoutsRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timeoutsRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      clearScheduled();
      clearRoundTimer();
    };
  }, [clearScheduled, clearRoundTimer]);

  const persistSession = useCallback(
    (exam: boolean) => {
      const finalScore = scoreRef.current;
      const modeName = exam
        ? 'Realistic Mode'
        : `${activeModeRef.current.charAt(0).toUpperCase()}${activeModeRef.current.slice(1)} Entry`;

      const entry: PincodeLog = {
        id: Date.now(),
        date: new Date().toLocaleDateString(),
        mode: modeName,
        score: finalScore,
        isExam: exam,
      };

      setLogs((prev) => {
        const next = [...prev, entry];
        writeLocalJSON(MEM_LOGS_KEY, next);
        return next;
      });
      updateZapnPB(finalScore);

      setLastSummary({
        modeLabel: modeName,
        score: finalScore,
        maxLen: maxLenRef.current,
        correctCount: correctCountRef.current,
        totalCount: totalCountRef.current,
        isExam: exam,
      });
    },
    []
  );

  const runNextSequence = useCallback(
    (lengthOverride?: number) => {
      clearScheduled();
      const runId = seqRunIdRef.current;
      const len = lengthOverride ?? seqLengthRef.current;

      const generated = Array.from({ length: len }, () => Math.floor(Math.random() * 10));
      setCurrentSeq(generated);
      setInputSeq([]);
      setFeedback(null);
      setFlashedDigit(null);
      setIsDisplaying(true);

      let cursorMs = 500;
      generated.forEach((digit, idx) => {
        scheduleTimeout(() => {
          if (seqRunIdRef.current !== runId) return;
          setFlashedDigit({ val: digit, key: runId * 100 + idx });
        }, cursorMs);

        cursorMs += 800;
        scheduleTimeout(() => {
          if (seqRunIdRef.current !== runId) return;
          setFlashedDigit(null);
        }, cursorMs);

        cursorMs += 200;
      });

      scheduleTimeout(() => {
        if (seqRunIdRef.current !== runId) return;
        setFlashedDigit(null);
        setIsDisplaying(false);
      }, cursorMs);
    },
    [clearScheduled, scheduleTimeout]
  );

  const handleEndRound = useCallback(() => {
    clearRoundTimer();
    clearScheduled();
    setFlashedDigit(null);
    setIsDisplaying(false);

    if (roundRef.current < 3) {
      setPhase('interstitial');
    } else {
      persistSession(true);
      setPhase('summary');
    }
  }, [clearRoundTimer, clearScheduled, persistSession]);

  const startCombinedRound = useCallback(
    (roundNum: 1 | 2 | 3) => {
      const cfg = ROUND_CONFIG[roundNum];
      roundRef.current = roundNum;
      activeModeRef.current = cfg.mode;
      seqLengthRef.current = 5;

      setRound(roundNum);
      setActiveMode(cfg.mode);
      setSeqLength(5);
      setTimeLeft(60);
      setPhase('playing');

      clearRoundTimer();
      let remaining = 60;
      timerIntervalRef.current = window.setInterval(() => {
        remaining -= 1;
        setTimeLeft(remaining);
        if (remaining <= 0) {
          handleEndRound();
        }
      }, 1000);

      runNextSequence(5);
    },
    [clearRoundTimer, handleEndRound, runNextSequence]
  );

  const startGame = useCallback(
    (mode: StartMode) => {
      clearScheduled();
      clearRoundTimer();

      scoreRef.current = 0;
      seqLengthRef.current = 5;
      maxLenRef.current = 5;
      correctCountRef.current = 0;
      totalCountRef.current = 0;
      setScore(0);
      setSeqLength(5);
      setFeedback(null);

      if (mode === 'combined') {
        isCombinedRef.current = true;
        setIsCombined(true);
        startCombinedRound(1);
      } else {
        isCombinedRef.current = false;
        activeModeRef.current = mode;
        roundRef.current = 1;
        setIsCombined(false);
        setActiveMode(mode);
        setRound(1);
        setPhase('playing');
        runNextSequence(5);
      }
    },
    [clearScheduled, clearRoundTimer, startCombinedRound, runNextSequence]
  );

  const startNextCombinedRound = useCallback(() => {
    const next = (roundRef.current + 1) as 1 | 2 | 3;
    if (next <= 3) {
      startCombinedRound(next);
    }
  }, [startCombinedRound]);

  const exitGame = useCallback(() => {
    clearScheduled();
    clearRoundTimer();
    setFlashedDigit(null);
    setIsDisplaying(false);

    // Match legacy: practice sessions save on End Session; combined exits without partial exam log
    if (!isCombinedRef.current && totalCountRef.current > 0) {
      persistSession(false);
      setPhase('summary');
    } else {
      setPhase('dashboard');
    }
  }, [clearScheduled, clearRoundTimer, persistSession]);

  const inputDigit = useCallback(
    (n: number) => {
      if (phase !== 'playing' || isDisplaying || feedback !== null) return;
      setInputSeq((prev) => (prev.length < seqLengthRef.current ? [...prev, n] : prev));
    },
    [phase, isDisplaying, feedback]
  );

  const backspace = useCallback(() => {
    if (phase !== 'playing' || isDisplaying || feedback !== null) return;
    setInputSeq((prev) => prev.slice(0, -1));
  }, [phase, isDisplaying, feedback]);

  const submitAnswer = useCallback(() => {
    if (phase !== 'playing' || isDisplaying || feedback !== null) return;
    if (inputSeq.length !== seqLengthRef.current) return;

    let targetStr = '';
    if (activeModeRef.current === 'repeat') {
      targetStr = currentSeq.join('');
    } else if (activeModeRef.current === 'reverse') {
      targetStr = [...currentSeq].reverse().join('');
    } else {
      targetStr = [...currentSeq].sort((a, b) => a - b).join('');
    }

    const inputStr = inputSeq.join('');
    const isCorrect = inputStr === targetStr;
    totalCountRef.current += 1;

    if (isCorrect) {
      correctCountRef.current += 1;
      scoreRef.current += 1;
      setScore(scoreRef.current);
      setFeedback({ kind: 'correct', target: targetStr });
      if (seqLengthRef.current < 8) {
        seqLengthRef.current += 1;
        setSeqLength(seqLengthRef.current);
        if (seqLengthRef.current > maxLenRef.current) {
          maxLenRef.current = seqLengthRef.current;
        }
      }
    } else {
      scoreRef.current -= 1;
      setScore(scoreRef.current);
      setFeedback({ kind: 'wrong', target: targetStr });
      if (seqLengthRef.current > 4) {
        seqLengthRef.current -= 1;
        setSeqLength(seqLengthRef.current);
      }
    }

    const nextLen = seqLengthRef.current;
    scheduleTimeout(() => {
      runNextSequence(nextLen);
    }, 1000);
  }, [phase, isDisplaying, feedback, inputSeq, currentSeq, scheduleTimeout, runNextSequence]);

  // Keyboard support
  useEffect(() => {
    if (phase !== 'playing') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        inputDigit(Number(e.key));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        submitAnswer();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, inputDigit, backspace, submitAnswer]);

  const highScore = useMemo(() => {
    if (logs.length === 0) return 0;
    return Math.max(...logs.map((l) => l.score));
  }, [logs]);

  const chartData = useMemo(
    () =>
      logs.map((l, i) => ({
        session: `#${i + 1}`,
        score: l.score,
        mode: l.mode,
      })),
    [logs]
  );

  const handleResetData = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    try {
      localStorage.removeItem(MEM_LOGS_KEY);
    } catch {
      // ignore
    }
    setLogs([]);
    setConfirmReset(false);
  };

  const modeBadgeLabel =
    activeMode === 'repeat'
      ? 'DIRECT ENTRY'
      : activeMode === 'reverse'
        ? 'REVERSE ENTRY'
        : 'SORTED ENTRY';

  const nextRoundCfg = round < 3 ? ROUND_CONFIG[(round + 1) as 1 | 2 | 3] : null;

  return (
    <GameShell
      title="Pincode Lab"
      category="Working Memory"
      backTo="/zap-n"
      accentTone="rose"
      hud={
        phase === 'playing' ? (
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-4 text-xs font-mono">
            <Badge tone="rose">{modeBadgeLabel}</Badge>
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-muted)] uppercase text-[10px]">Len</span>
              <span className="font-bold text-[var(--text-primary)]">{seqLength}</span>
            </div>
            {isCombined && (
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--text-muted)] uppercase text-[10px]">Time</span>
                <span
                  className={cn(
                    'font-bold tabular-nums',
                    timeLeft <= 10 ? 'text-[var(--tone-rose)] animate-pulse' : 'text-[var(--tone-amber)]'
                  )}
                >
                  {timeLeft}s
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-muted)] uppercase text-[10px]">Score</span>
              <span className="font-bold text-[var(--tone-emerald)] tabular-nums">{score}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3.5 sm:gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
              <span className="text-[var(--text-muted)] uppercase text-[10px]">Best</span>
              <span className="font-bold text-[var(--text-primary)] tabular-nums">{highScore}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-muted)] uppercase text-[10px]">Sessions</span>
              <span className="font-bold text-[var(--text-secondary)] tabular-nums">{logs.length}</span>
            </div>
          </div>
        )
      }
      footerHint={
        <span className="hidden sm:inline">
          {phase === 'playing'
            ? 'Keyboard: 0–9 to input · Backspace to erase · Enter to submit'
            : 'Adaptive span: 4–8 digits · +1 correct, −1 wrong'}
        </span>
      }
    >
      {phase === 'dashboard' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Mode Selection */}
          <div className="lg:col-span-5 space-y-5">
            <Panel accent="rose">
              <div className="flex items-center gap-3.5 mb-6">
                <div className="w-11 h-11 rounded-xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] flex items-center justify-center text-[var(--tone-rose)]">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-editorial text-xl font-medium tracking-tight text-[var(--text-primary)]">
                    Pincode Protocol
                  </h2>
                  <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Short-Term Numerical Recall
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => startGame('repeat')}
                  className="w-full min-h-[44px] text-left p-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] hover:border-[var(--tone-sky-border)] hover:bg-[var(--bg-surface-hover)] transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-primary)] group-hover:text-[var(--tone-sky)] transition-colors">
                      Direct Entry
                    </span>
                    <Badge tone="sky">Practice</Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Memorize and input the digit sequence in exact order.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => startGame('reverse')}
                  className="w-full min-h-[44px] text-left p-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] hover:border-[var(--tone-rose-border)] hover:bg-[var(--bg-surface-hover)] transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-primary)] group-hover:text-[var(--tone-rose)] transition-colors">
                      Reverse Entry
                    </span>
                    <Badge tone="rose">Practice</Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Input the security code backwards (123 → 321).
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => startGame('sort')}
                  className="w-full min-h-[44px] text-left p-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] hover:border-[var(--tone-amber-border)] hover:bg-[var(--bg-surface-hover)] transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-primary)] group-hover:text-[var(--tone-amber)] transition-colors">
                      Sorted Entry
                    </span>
                    <Badge tone="amber">Practice</Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Reorder flashed digits lowest to highest (315 → 135).
                  </p>
                </button>

                <div className="h-px bg-[var(--border-subtle)] my-4" />

                <button
                  type="button"
                  onClick={() => startGame('combined')}
                  className="w-full min-h-[44px] text-left p-4 rounded-xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] hover:border-[var(--tone-rose)] transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--tone-rose)] transition-colors">
                      Realistic Mode
                    </span>
                    <Badge tone="rose">Exam Mode</Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    3 sequential rounds (Direct → Reverse → Sorted). 60s each with adaptive digit span (4–8).
                  </p>
                </button>
              </div>
            </Panel>
          </div>

          {/* Right: Telemetry & Logs */}
          <div className="lg:col-span-7 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <MetricTile label="High Score" value={highScore} tone="rose" sublabel="pts" />
              <MetricTile label="Total Sessions" value={logs.length} tone="default" sublabel="logged" />
            </div>

            <Panel className="h-60 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Retention Trend
                </h3>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {logs.length > 0 ? `Last ${logs.length} runs` : 'No sessions yet'}
                </span>
              </div>
              <div className="flex-1 min-h-0">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 6, right: 8, bottom: 0, left: -24 }}>
                      <defs>
                        <linearGradient id="pincodeGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--tone-rose)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--tone-rose)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                      <YAxis
                        stroke="var(--text-muted)"
                        tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ stroke: 'var(--border-strong)' }}
                        content={<PincodeChartTooltip />}
                      />
                      <Area
                        type="monotone"
                        dataKey="score"
                        stroke="var(--tone-rose)"
                        strokeWidth={2}
                        fill="url(#pincodeGrad)"
                        dot={{ r: 3, fill: 'var(--tone-rose)' }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                    Complete a session to populate retention telemetry
                  </div>
                )}
              </div>
            </Panel>

            <Panel>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Recent Audit Logs
                  </h3>
                </div>
                {logs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetData}
                    onBlur={() => setConfirmReset(false)}
                    className="min-h-[44px] px-3 inline-flex items-center rounded-xl text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--tone-rose)] hover:bg-[var(--tone-rose-soft)] transition-colors cursor-pointer"
                  >
                    {confirmReset ? 'Confirm Reset?' : 'Reset Data'}
                  </button>
                )}
              </div>

              {logs.length === 0 ? (
                <p className="text-xs font-mono text-[var(--text-muted)] py-4 text-center">
                  No recorded sessions in local storage.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-1">
                  {[...logs].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3.5 py-2.5 flex items-center justify-between"
                    >
                      <div>
                        <span className="block text-[10px] font-mono text-[var(--text-muted)]">
                          {entry.date}
                        </span>
                        <span
                          className={cn(
                            'text-xs font-bold',
                            entry.isExam ? 'text-[var(--tone-rose)]' : 'text-[var(--text-primary)]'
                          )}
                        >
                          {entry.mode}
                        </span>
                      </div>
                      <span className="font-mono text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
                        {entry.score}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      {phase === 'playing' && (
        <div className="max-w-lg mx-auto">
          <Panel accent="rose" className="space-y-4 sm:space-y-6">
            {/* Exam timer bar */}
            {isCombined && (
              <div>
                <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-1.5">
                  <span>
                    Round {round}/3 · {ROUND_CONFIG[round].shortLabel}
                  </span>
                  <span className={timeLeft <= 10 ? 'text-[var(--tone-rose)] font-bold' : ''}>
                    {timeLeft}s remaining
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--bg-inset)] border border-[var(--border-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--tone-rose)] transition-all duration-1000 ease-linear"
                    style={{ width: `${(timeLeft / 60) * 100}%` }}
                  />
                </div>
              </div>
            )}

            {/* Flash & Input Display */}
            <div className="min-h-[10rem] sm:h-44 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-strong)] flex flex-col items-center justify-center relative overflow-hidden py-7 px-2">
              <div className="absolute top-3 left-4 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
                {isDisplaying
                  ? 'Memorize Sequence'
                  : feedback
                    ? feedback.kind === 'correct'
                      ? 'Verified'
                      : 'Expected Code'
                    : `Input (${activeMode})`}
              </div>

              {isDisplaying ? (
                flashedDigit !== null ? (
                  <span
                    key={flashedDigit.key}
                    className="font-mono text-7xl sm:text-8xl font-black text-[var(--text-primary)] select-none animate-pulse"
                  >
                    {flashedDigit.val}
                  </span>
                ) : (
                  <span className="w-3 h-3 rounded-full bg-[var(--border-strong)]" />
                )
              ) : feedback ? (
                feedback.kind === 'correct' ? (
                  <div className="flex items-center gap-3 text-[var(--tone-emerald)]">
                    <CheckCircle2 className="w-10 h-10 sm:w-12 sm:h-12" />
                    <span className="font-mono text-2xl font-bold tracking-widest">MATCH</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-[var(--tone-rose)]">
                    <div className="flex items-center gap-2">
                      <XCircle className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em]">
                        Correct Sequence
                      </span>
                    </div>
                    <span className="font-mono text-2xl sm:text-3xl font-black tracking-[0.18em] sm:tracking-[0.28em] text-[var(--tone-rose)]">
                      {feedback.target}
                    </span>
                  </div>
                )
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2.5 px-2 sm:px-4 w-full">
                  {Array.from({ length: seqLength }).map((_, idx) => {
                    const val = inputSeq[idx];
                    return (
                      <div
                        key={idx}
                        className={cn(
                          'min-h-[44px] h-11 sm:h-12 rounded-lg border flex items-center justify-center font-mono font-bold transition-colors',
                          seqLength >= 7
                            ? 'w-[30px] sm:w-11 text-lg sm:text-2xl'
                            : 'w-9 sm:w-11 text-xl sm:text-2xl',
                          val !== undefined
                            ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                        )}
                      >
                        {val !== undefined ? val : '_'}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Keypad */}
            <div
              className={cn(
                'grid grid-cols-3 gap-2.5 transition-opacity',
                (isDisplaying || feedback !== null) && 'opacity-40 pointer-events-none'
              )}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => inputDigit(n)}
                  className="h-14 sm:h-16 rounded-xl glass-pill border border-[var(--border-strong)] hover:border-[var(--tone-rose-border)] hover:bg-[var(--bg-surface-hover)] active:scale-95 active:bg-[var(--tone-rose-soft)] font-mono text-2xl font-bold text-[var(--text-primary)] transition-all cursor-pointer select-none"
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                onClick={backspace}
                aria-label="Backspace"
                className="h-14 sm:h-16 rounded-xl glass-pill border border-[var(--border-strong)] hover:border-[var(--tone-rose-border)] hover:bg-[var(--tone-rose-soft)] active:scale-95 text-[var(--tone-rose)] flex items-center justify-center transition-all cursor-pointer"
              >
                <Delete className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => inputDigit(0)}
                className="h-14 sm:h-16 rounded-xl glass-pill border border-[var(--border-strong)] hover:border-[var(--tone-rose-border)] hover:bg-[var(--bg-surface-hover)] active:scale-95 active:bg-[var(--tone-rose-soft)] font-mono text-2xl font-bold text-[var(--text-primary)] transition-all cursor-pointer select-none"
              >
                0
              </button>
              <button
                type="button"
                onClick={submitAnswer}
                disabled={inputSeq.length !== seqLength}
                aria-label="Submit"
                className={cn(
                  'h-14 sm:h-16 rounded-xl border flex items-center justify-center transition-all active:scale-95',
                  inputSeq.length === seqLength
                    ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white shadow-sm cursor-pointer'
                    : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-50 cursor-not-allowed'
                )}
              >
                <CornerDownLeft className="w-6 h-6" />
              </button>
            </div>

            <div className="flex justify-center pt-1">
              <Button variant="ghost" size="md" className="min-h-[44px]" onClick={exitGame}>
                End Session
              </Button>
            </div>
          </Panel>
        </div>
      )}

      {phase === 'interstitial' && nextRoundCfg && (
        <div className="max-w-lg mx-auto">
          <Panel accent="rose" className="text-center py-8 sm:py-10 space-y-5">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] text-[var(--tone-rose)] mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <Badge tone="rose" className="mb-3">
                Next Protocol · Round {round + 1} of 3
              </Badge>
              <h2 className="font-editorial text-2xl sm:text-3xl font-medium tracking-tight text-[var(--text-primary)]">
                {nextRoundCfg.label}
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
                {nextRoundCfg.desc}
              </p>
            </div>
            <div className="text-xs font-mono text-[var(--text-muted)]">
              Current Score: <span className="text-[var(--tone-emerald)] font-bold">{score}</span> · Span resets to 5 digits
            </div>
            <Button variant="danger" size="lg" onClick={startNextCombinedRound} className="px-8 min-h-[44px]">
              <Play className="w-4 h-4" />
              Initiate Round {round + 1}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Panel>
        </div>
      )}

      {phase === 'summary' && lastSummary && (
        <div className="max-w-lg mx-auto">
          <Panel accent="emerald" className="text-center py-8 space-y-6">
            <div>
              <Badge tone={lastSummary.isExam ? 'rose' : 'emerald'} className="mb-2">
                {lastSummary.modeLabel} Complete
              </Badge>
              <div className="font-mono text-5xl font-black text-[var(--text-primary)] tabular-nums mt-2">
                {lastSummary.score}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mt-1">
                Final Score
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              <MetricTile
                label="Accuracy"
                value={
                  lastSummary.totalCount > 0
                    ? `${Math.round((lastSummary.correctCount / lastSummary.totalCount) * 100)}%`
                    : '—'
                }
                tone="emerald"
              />
              <MetricTile
                label="Trials"
                value={`${lastSummary.correctCount}/${lastSummary.totalCount}`}
                tone="sky"
              />
              <MetricTile label="Peak Span" value={lastSummary.maxLen} sublabel="digits" tone="amber" />
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button
                variant="primary"
                size="lg"
                className="min-h-[44px]"
                onClick={() => startGame(lastSummary.isExam ? 'combined' : activeMode)}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Run Again
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="min-h-[44px]"
                onClick={() => setPhase('dashboard')}
              >
                Back to Dashboard
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </GameShell>
  );
}
