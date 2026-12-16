import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Binary,
  Play,
  RotateCcw,
  Flag,
  Trophy,
  ShieldAlert,
  Flame,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  YAxis,
  Tooltip,
} from 'recharts';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { GameShell, Panel, Button, Badge, MetricTile } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

const AMBIGUOUS_SET = ['0', 'O', '1', 'I', 'l', '8', 'B', '5', 'S', '2', 'Z'];
const STANDARD_SET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const LOOKALIKES: Record<string, string> = {
  '0': 'O',
  O: '0',
  '1': 'I',
  I: '1',
  l: '1',
  '8': 'B',
  B: '8',
  '5': 'S',
  S: '5',
  '2': 'Z',
  Z: '2',
};

interface ActiveConfig {
  length: number;
  strict: boolean;
  timerLimit: number; // 0 = unlimited count-up
}

interface AccuracyPoint {
  attempt: number;
  acc: number;
}

type FlashState = 'none' | 'success' | 'error';

function loadCodeComparePB(): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const val = map.codecompare;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function saveCodeComparePB(score: number): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const prev =
    typeof map.codecompare === 'number' && Number.isFinite(map.codecompare) ? map.codecompare : 0;
  if (score > prev) {
    writeLocalJSON(ZAPN_PB_KEY, { ...map, codecompare: score });
    return score;
  }
  return prev;
}

function generateString(len: number, strict: boolean): string {
  const charSet = strict ? STANDARD_SET + AMBIGUOUS_SET.join('') : STANDARD_SET;
  let result = '';
  for (let i = 0; i < len; i++) {
    result += charSet.charAt(Math.floor(Math.random() * charSet.length));
  }
  return result;
}

function mutateString(str: string, strict: boolean): string {
  const arr = str.split('');
  const idx = Math.floor(Math.random() * arr.length);
  const char = arr[idx];

  if (strict && LOOKALIKES[char] && Math.random() > 0.3) {
    arr[idx] = LOOKALIKES[char];
    return arr.join('');
  }

  const charSet = strict ? STANDARD_SET + AMBIGUOUS_SET.join('') : STANDARD_SET;
  let newChar = char;
  let safety = 0;
  while (newChar === char && safety < 50) {
    newChar = charSet.charAt(Math.floor(Math.random() * charSet.length));
    safety++;
  }
  if (newChar === char) newChar = char === 'A' ? 'B' : 'A';
  arr[idx] = newChar;
  return arr.join('');
}

function buildRound(len: number, strict: boolean): { target: string; options: string[] } {
  const target = generateString(len, strict);
  const options: string[] = [target];
  let tries = 0;

  while (options.length < 4 && tries < 100) {
    const fake = mutateString(target, strict);
    if (!options.includes(fake)) {
      options.push(fake);
    }
    tries++;
  }

  while (options.length < 4) {
    const fallback = generateString(len, strict);
    if (!options.includes(fallback)) {
      options.push(fallback);
    }
  }

  // Fisher-Yates shuffle
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }

  return { target, options };
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(clamped / 60)).padStart(2, '0');
  const s = String(clamped % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function CodeCompareChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value?: number }>;
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const val = payload[0]?.value;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-xs font-mono">
      <div className="text-[var(--text-muted)] mb-0.5">Attempt #{label}</div>
      <div className="font-semibold text-[var(--tone-amber)]">{val}% Accuracy</div>
    </div>
  );
}

export function CodeCompareGamePage() {
  // Draft settings
  const [draftLength, setDraftLength] = useState(6);
  const [draftStrict, setDraftStrict] = useState(false);
  const [draftTimerLimit, setDraftTimerLimit] = useState(0); // 0 = unlimited, 60, 120

  // Active config & phase
  const [config, setConfig] = useState<ActiveConfig>({
    length: 6,
    strict: false,
    timerLimit: 0,
  });
  const [phase, setPhase] = useState<'idle' | 'active' | 'complete'>('idle');

  // Round state
  const [targetCode, setTargetCode] = useState<string>('READY');
  const [options, setOptions] = useState<string[]>([]);
  const [flash, setFlash] = useState<FlashState>('none');

  // Telemetry state
  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cpm, setCpm] = useState(0);
  const [accSeries, setAccSeries] = useState<AccuracyPoint[]>([]);
  const [personalBest, setPersonalBest] = useState<number>(() => loadCodeComparePB());

  // Refs for clean timers & keyboard handling
  const phaseRef = useRef<'idle' | 'active' | 'complete'>('idle');
  const scoreRef = useRef(0);
  const startTimeRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const finishSession = useCallback(() => {
    clearTimers();
    phaseRef.current = 'complete';
    setPhase('complete');
    setPersonalBest(saveCodeComparePB(scoreRef.current));
  }, [clearTimers]);

  const startGame = useCallback(() => {
    clearTimers();
    const nextCfg: ActiveConfig = {
      length: draftLength,
      strict: draftStrict,
      timerLimit: draftTimerLimit,
    };
    setConfig(nextCfg);

    scoreRef.current = 0;
    startTimeRef.current = Date.now();
    phaseRef.current = 'active';

    setScore(0);
    setCorrectCount(0);
    setAttempts(0);
    setStreak(0);
    setBestStreak(0);
    setElapsedSec(0);
    setCpm(0);
    setAccSeries([]);
    setFlash('none');
    setPhase('active');

    const first = buildRound(nextCfg.length, nextCfg.strict);
    setTargetCode(first.target);
    setOptions(first.options);

    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTimeRef.current) / 1000);
      setElapsedSec(elapsed);
      setCpm(Math.round((scoreRef.current / Math.max(elapsed, 1)) * 60));

      if (nextCfg.timerLimit > 0 && elapsed >= nextCfg.timerLimit) {
        finishSession();
      }
    }, 500);
  }, [clearTimers, draftLength, draftStrict, draftTimerLimit, finishSession]);

  const triggerFlash = useCallback((kind: FlashState) => {
    setFlash(kind);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlash('none');
      flashTimerRef.current = null;
    }, 200);
  }, []);

  const handleGuess = useCallback(
    (chosen: string) => {
      if (phaseRef.current !== 'active') return;

      const isCorrect = chosen === targetCode;
      const nextAttempts = attempts + 1;
      const nextCorrect = isCorrect ? correctCount + 1 : correctCount;
      const nextScore = isCorrect ? scoreRef.current + 1 : Math.max(0, scoreRef.current - 1);
      const nextStreak = isCorrect ? streak + 1 : 0;

      scoreRef.current = nextScore;
      setAttempts(nextAttempts);
      setCorrectCount(nextCorrect);
      setScore(nextScore);
      setStreak(nextStreak);
      if (nextStreak > bestStreak) setBestStreak(nextStreak);

      const elapsed = Math.max(1, (Date.now() - startTimeRef.current) / 1000);
      setCpm(Math.round((nextScore / elapsed) * 60));

      if (isCorrect) {
        setPersonalBest(saveCodeComparePB(nextScore));
        triggerFlash('success');
      } else {
        triggerFlash('error');
      }

      const accPct = Math.round((nextCorrect / nextAttempts) * 100);
      setAccSeries((prev) => {
        const next = [...prev, { attempt: nextAttempts, acc: accPct }];
        return next.length > 50 ? next.slice(-50) : next;
      });

      const nextRound = buildRound(config.length, config.strict);
      setTargetCode(nextRound.target);
      setOptions(nextRound.options);
    },
    [targetCode, attempts, correctCount, streak, bestStreak, config.length, config.strict, triggerFlash]
  );

  // Keyboard shortcuts: 1-4 select options
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;

      const keyMap: Record<string, number> = {
        '1': 0,
        '2': 1,
        '3': 2,
        '4': 3,
      };
      const idx = keyMap[e.key];
      if (idx !== undefined && options[idx] !== undefined) {
        e.preventDefault();
        handleGuess(options[idx]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options, handleGuess]);

  const accuracy = attempts > 0 ? Math.round((correctCount / attempts) * 100) : 100;
  const clockDisplay =
    config.timerLimit > 0
      ? formatClock(Math.max(0, config.timerLimit - elapsedSec))
      : formatClock(elapsedSec);

  return (
    <GameShell
      title="Code Compare"
      category="Data Accuracy"
      backTo="/zap-n"
      accentTone="amber"
      maxWidthClass="max-w-6xl"
      hud={
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              {config.timerLimit > 0 ? 'Remaining' : 'Time'}
            </div>
            <div
              className={cn(
                'font-mono text-base font-extrabold tabular-nums',
                config.timerLimit > 0 && config.timerLimit - elapsedSec <= 10 && phase === 'active'
                  ? 'text-[var(--tone-rose)]'
                  : 'text-[var(--text-primary)]'
              )}
            >
              {clockDisplay}
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--tone-amber)]">
              Speed
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--tone-amber)] tabular-nums">
              {cpm} <span className="text-xs text-[var(--text-muted)]">CPM</span>
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Accuracy
            </div>
            <div
              className={cn(
                'font-mono text-sm font-bold tabular-nums',
                accuracy >= 95
                  ? 'text-[var(--tone-emerald)]'
                  : accuracy >= 80
                    ? 'text-[var(--tone-amber)]'
                    : 'text-[var(--tone-rose)]'
              )}
            >
              {accuracy}%
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Score
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--text-primary)] tabular-nums">
              {score}
            </div>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Shortcuts: Press [1] [2] [3] [4] or click to select the exact matching code  •  -1 pt on error
        </span>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Protocol Setup & Accuracy Trend */}
        <div className="lg:col-span-4 space-y-5">
          <Panel accent="amber">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <Binary className="w-4 h-4 text-[var(--tone-amber)]" />
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-primary)]">
                  Protocol Setup
                </h2>
              </div>
              <span className="font-mono text-[10px] font-semibold text-[var(--tone-amber)]">
                PB: {personalBest} pts
              </span>
            </div>

            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  <span>String Length</span>
                  <span className="text-[var(--tone-amber)] font-bold">{draftLength} Chars</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={12}
                  step={1}
                  value={draftLength}
                  onChange={(e) => setDraftLength(Number(e.target.value))}
                  className="terminal-range w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  <span>Timer Mode</span>
                  <span className="text-[var(--text-primary)] font-bold">
                    {draftTimerLimit === 0 ? 'Unlimited' : `${draftTimerLimit}s Sprint`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { val: 0, label: 'Unlimited' },
                    { val: 60, label: '60s' },
                    { val: 120, label: '120s' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setDraftTimerLimit(opt.val)}
                      className={cn(
                        'min-h-[44px] py-2 rounded-xl text-xs font-mono font-semibold border transition-colors cursor-pointer',
                        draftTimerLimit === opt.val
                          ? 'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]'
                          : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] p-3.5 min-h-[44px] cursor-pointer transition-colors">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    <ShieldAlert className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
                    Strict Mode
                  </span>
                  <input
                    type="checkbox"
                    checked={draftStrict}
                    onChange={(e) => setDraftStrict(e.target.checked)}
                    className="accent-[var(--accent)] w-4 h-4 cursor-pointer"
                  />
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  Introduces ambiguous lookalikes (<code className="text-[var(--tone-amber)] font-semibold">0/O</code>,{' '}
                  <code className="text-[var(--tone-amber)] font-semibold">1/I/l</code>,{' '}
                  <code className="text-[var(--tone-amber)] font-semibold">8/B</code>,{' '}
                  <code className="text-[var(--tone-amber)] font-semibold">5/S</code>,{' '}
                  <code className="text-[var(--tone-amber)] font-semibold">2/Z</code>) to stress visual precision.
                </p>
              </label>

              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="flex-1 min-h-[44px]"
                  onClick={startGame}
                >
                  {phase === 'active' ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restart Session
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Initialize Session
                    </>
                  )}
                </Button>
                {phase === 'active' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    onClick={finishSession}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Finish
                  </Button>
                )}
              </div>
            </div>
          </Panel>

          {/* Accuracy Trend Chart */}
          <Panel>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Accuracy Trend
              </h3>
              <Badge tone="amber">
                <Flame className="w-3 h-3" />
                Streak {streak}
              </Badge>
            </div>
            <div className="h-32 w-full">
              {accSeries.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={accSeries} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="ccAccGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--tone-amber)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--tone-amber)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                    <YAxis domain={[0, 100]} hide />
                    <Tooltip
                      cursor={{ stroke: 'var(--border-strong)' }}
                      content={<CodeCompareChartTooltip />}
                    />
                    <Area
                      type="monotone"
                      dataKey="acc"
                      stroke="var(--tone-amber)"
                      fill="url(#ccAccGrad)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                  Submit matches to plot accuracy curve
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Right Column: Comparison Stage */}
        <div
          className={cn(
            'lg:col-span-8 flex flex-col',
            phase !== 'idle' && 'order-first lg:order-none'
          )}
        >
          <Panel
            className={cn(
              'flex-1 flex flex-col justify-between min-h-[460px] sm:min-h-[500px] transition-colors duration-150',
              flash === 'success' && 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)]',
              flash === 'error' && 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
            )}
          >
            {phase === 'complete' ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] text-[var(--tone-amber)] flex items-center justify-center mb-4">
                  <Trophy className="w-7 h-7" />
                </div>
                <Badge tone="amber" className="mb-3">
                  Session Summary
                </Badge>
                <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[var(--text-primary)] tracking-tight mb-1">
                  Verification Audit Complete
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mb-6">
                  {config.length}-char sequences • {config.strict ? 'Strict Lookalikes ON' : 'Standard Charset'} •{' '}
                  {formatClock(elapsedSec)} elapsed
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-2xl mb-7 text-left">
                  <MetricTile label="Net Score" value={score} sublabel={`PB ${personalBest}`} tone="amber" />
                  <MetricTile label="Speed" value={cpm} sublabel="CPM" tone="sky" />
                  <MetricTile
                    label="Accuracy"
                    value={`${accuracy}%`}
                    sublabel={`${correctCount}/${attempts}`}
                    tone="emerald"
                  />
                  <MetricTile label="Best Streak" value={bestStreak} tone="violet" />
                </div>

                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="min-h-[44px]"
                  onClick={startGame}
                >
                  <RotateCcw className="w-4 h-4" />
                  Start New Session
                </Button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={config.strict ? 'rose' : 'amber'}>
                    {config.strict ? 'Strict Lookalikes' : 'Standard Set'} • {config.length} Chars
                  </Badge>
                  <div className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    Hits: <span className="text-[var(--tone-emerald)] font-bold">{correctCount}</span> /{' '}
                    {attempts}
                  </div>
                </div>

                {/* Target Code Display */}
                <div className="text-center my-6 sm:my-8 flex flex-col items-center">
                  <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-3 sm:mb-4">
                    Identify Exact Match
                  </div>
                  <div className="inline-flex items-center justify-center w-full max-w-md rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-strong)] px-4 sm:px-8 py-5 sm:py-6 shadow-sm">
                    <span className="font-mono text-2xl sm:text-4xl lg:text-5xl font-black tracking-[0.12em] sm:tracking-[0.2em] text-[var(--text-primary)] select-none">
                      {targetCode}
                    </span>
                  </div>
                </div>

                {/* 4 Options Grid */}
                <div className="w-full max-w-2xl mx-auto pb-2 sm:pb-4">
                  {phase === 'idle' ? (
                    <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-6 sm:p-8 text-center">
                      <p className="font-mono text-xs text-[var(--text-secondary)] mb-4">
                        Configure sequence length &amp; strict mode, then press{' '}
                        <strong className="text-[var(--text-primary)]">Initialize Session</strong> to begin.
                      </p>
                      <Button
                        type="button"
                        variant="primary"
                        size="lg"
                        className="min-h-[44px]"
                        onClick={startGame}
                      >
                        <Play className="w-4 h-4" />
                        Initialize Session
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5">
                      {options.map((opt, idx) => (
                        <button
                          key={`${idx}-${opt}`}
                          type="button"
                          onClick={() => handleGuess(opt)}
                          className="group relative rounded-xl glass-pill hover:bg-[var(--bg-surface-hover)] border border-[var(--border-strong)] hover:border-[var(--tone-amber-border)] active:scale-[0.98] min-h-[56px] py-4 px-4 sm:pl-12 sm:pr-4 transition-all cursor-pointer flex items-center justify-center"
                        >
                          <span className="hidden sm:inline-flex absolute left-3.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md bg-[var(--bg-inset)] border border-[var(--border-subtle)] font-mono text-[11px] font-bold text-[var(--text-muted)] group-hover:text-[var(--tone-amber)] group-hover:border-[var(--tone-amber-border)] items-center justify-center">
                            {idx + 1}
                          </span>
                          <span className="font-mono text-lg sm:text-xl font-bold tracking-[0.12em] sm:tracking-[0.16em] text-[var(--text-primary)] select-none">
                            {opt}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </Panel>
        </div>
      </div>
    </GameShell>
  );
}
