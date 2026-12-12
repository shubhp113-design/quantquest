import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  RotateCcw,
  Trophy,
  ArrowLeft,
  ArrowRight,
  Zap,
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

type ArrowDir = 'UP' | 'RIGHT' | 'DOWN' | 'LEFT';
type ActiveTask = 'top' | 'bottom';

interface TrialData {
  task: ActiveTask;
  mathStr: string;
  arrows1: ArrowDir[];
  arrows2: ArrowDir[];
  answer: boolean;
}

interface LatencyPoint {
  trial: number;
  ms: number;
  isSwitch: boolean;
}

const ARROW_DIRS: ArrowDir[] = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

function readSwitchPB(): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  return typeof existing.theswitch === 'number' ? existing.theswitch : 0;
}

function updateSwitchPB(score: number): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  const best =
    typeof existing.theswitch === 'number' ? Math.max(existing.theswitch, score) : score;
  writeLocalJSON(ZAPN_PB_KEY, { ...existing, theswitch: best });
  return best;
}

function generateTrial(): TrialData {
  const task: ActiveTask = Math.random() > 0.5 ? 'top' : 'bottom';

  // Exact legacy math generation
  const n1 = Math.floor(Math.random() * 20) + 1;
  const n2 = Math.floor(Math.random() * 20) + 1;
  const op = Math.random() > 0.5 ? '+' : '-';
  const v1 = op === '-' && n2 > n1 ? n2 : n1;
  const v2 = op === '-' && n2 > n1 ? n1 : n2;
  const mathStr = `${v1} ${op} ${v2}`;
  const mathRes = op === '+' ? v1 + v2 : v1 - v2;
  const isOdd = mathRes % 2 !== 0;

  // Exact legacy arrow generation
  const row1: ArrowDir[] = Array.from(
    { length: 4 },
    () => ARROW_DIRS[Math.floor(Math.random() * 4)]
  );
  const isIdentical = Math.random() > 0.5;
  const row2: ArrowDir[] = [...row1];

  if (!isIdentical) {
    const idx = Math.floor(Math.random() * 4);
    let replacement = row1[idx];
    while (replacement === row1[idx]) {
      replacement = ARROW_DIRS[Math.floor(Math.random() * 4)];
    }
    row2[idx] = replacement;
  }

  return {
    task,
    mathStr,
    arrows1: row1,
    arrows2: row2,
    answer: task === 'top' ? isOdd : isIdentical,
  };
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function ArrowGlyph({ dir }: { dir: ArrowDir }) {
  const rotClass =
    dir === 'UP'
      ? 'rotate-0'
      : dir === 'RIGHT'
        ? 'rotate-90'
        : dir === 'DOWN'
          ? 'rotate-180'
          : '-rotate-90';

  return (
    <div className={cn('w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center', rotClass)}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="w-full h-full text-slate-100"
      >
        <line x1="12" y1="19" x2="12" y2="5" />
        <polyline points="5 12 12 5 19 12" />
      </svg>
    </div>
  );
}

export function TheSwitchGamePage() {
  const [duration, setDuration] = useState(60);
  const [active, setActive] = useState(false);
  const [finished, setFinished] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [total, setTotal] = useState(0);
  const [pb, setPb] = useState<number>(() => readSwitchPB());
  const [trial, setTrial] = useState<TrialData | null>(null);
  const [flash, setFlash] = useState<'none' | 'success' | 'error'>('none');
  const [latencies, setLatencies] = useState<LatencyPoint[]>([]);

  const activeRef = useRef(false);
  const trialRef = useRef<TrialData | null>(null);
  const prevTaskRef = useRef<ActiveTask | null>(null);
  const roundStartRef = useRef(0);
  const scoreRef = useRef(0);
  const totalRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const flashTimeoutRef = useRef<number | null>(null);
  const allCorrectLatenciesRef = useRef<{ ms: number; isSwitch: boolean }[]>([]);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (flashTimeoutRef.current !== null) {
      window.clearTimeout(flashTimeoutRef.current);
      flashTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const endGame = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    setFinished(true);
    clearTimers();
    setPb(updateSwitchPB(scoreRef.current));
  }, [clearTimers]);

  const advanceTrial = useCallback(() => {
    const next = generateTrial();
    trialRef.current = next;
    setTrial(next);
    roundStartRef.current = performance.now();
  }, []);

  const startGame = useCallback(() => {
    clearTimers();
    activeRef.current = true;
    scoreRef.current = 0;
    totalRef.current = 0;
    prevTaskRef.current = null;
    allCorrectLatenciesRef.current = [];

    setActive(true);
    setFinished(false);
    setScore(0);
    setTotal(0);
    setTimeLeft(duration);
    setLatencies([]);
    setFlash('none');

    advanceTrial();

    let remaining = duration;
    timerRef.current = window.setInterval(() => {
      remaining -= 1;
      setTimeLeft(remaining);
      if (remaining <= 0) {
        endGame();
      }
    }, 1000);
  }, [clearTimers, duration, advanceTrial, endGame]);

  const handleInput = useCallback(
    (choice: boolean) => {
      if (!activeRef.current || !trialRef.current) return;

      const latencyMs = Math.round(performance.now() - roundStartRef.current);
      const isSwitch = prevTaskRef.current !== null && prevTaskRef.current !== trialRef.current.task;
      prevTaskRef.current = trialRef.current.task;

      totalRef.current += 1;
      const trialIndex = totalRef.current;
      setTotal(trialIndex);

      const isCorrect = choice === trialRef.current.answer;

      if (isCorrect) {
        scoreRef.current += 1;
        setScore(scoreRef.current);
        allCorrectLatenciesRef.current.push({ ms: latencyMs, isSwitch });
      }

      setFlash(isCorrect ? 'success' : 'error');
      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
      }
      flashTimeoutRef.current = window.setTimeout(() => {
        setFlash('none');
      }, 220);

      setLatencies((prev) => [...prev, { trial: trialIndex, ms: latencyMs, isSwitch }].slice(-50));

      advanceTrial();
    },
    [advanceTrial]
  );

  // Keyboard listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleInput(false);
      } else if (
        e.key === 'ArrowRight' ||
        e.key.toLowerCase() === 'd' ||
        e.key.toLowerCase() === 'y'
      ) {
        e.preventDefault();
        handleInput(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleInput]);

  const stats = useMemo(() => {
    const acc = total > 0 ? Math.round((score / total) * 100) : 0;
    const correct = allCorrectLatenciesRef.current;
    const avgRt =
      correct.length > 0
        ? Math.round(correct.reduce((a, b) => a + b.ms, 0) / correct.length)
        : 0;
    const switchArr = correct.filter((x) => x.isSwitch);
    const stayArr = correct.filter((x) => !x.isSwitch);
    const switchMean =
      switchArr.length > 0
        ? switchArr.reduce((a, b) => a + b.ms, 0) / switchArr.length
        : 0;
    const stayMean =
      stayArr.length > 0 ? stayArr.reduce((a, b) => a + b.ms, 0) / stayArr.length : 0;
    const switchCost =
      switchArr.length > 0 && stayArr.length > 0 ? Math.round(switchMean - stayMean) : null;
    return { acc, avgRt, switchCost };
  }, [score, total]);

  const renderTaskBox = (position: ActiveTask) => {
    const isActiveBox = active && trial?.task === position;
    const label = position === 'top' ? 'Math: Is Odd?' : 'Arrows: Match?';

    return (
      <div
        className={cn(
          'w-full rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4 relative min-h-[126px] border-2 transition-all duration-150',
          isActiveBox
            ? 'opacity-100 scale-[1.015] border-amber-400 bg-amber-500/[0.06] shadow-[0_0_28px_rgba(245,158,11,0.16)]'
            : 'opacity-30 scale-[0.985] border-slate-800 bg-slate-900/50 grayscale'
        )}
      >
        <div
          className={cn(
            'absolute left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-[0.16em] bg-[#0c121e]',
            position === 'top' ? '-top-3' : '-bottom-3',
            isActiveBox
              ? 'border-amber-500/60 text-amber-400'
              : 'border-slate-800 text-slate-500'
          )}
        >
          {label}
        </div>

        {/* Left Half: Math */}
        <div className="w-full sm:w-1/2 sm:border-r border-slate-800/80 sm:pr-4 flex items-center justify-center">
          <span className="font-mono text-3xl sm:text-4xl font-black text-white tracking-wider tabular-nums">
            {trial ? trial.mathStr : '— + —'}
          </span>
        </div>

        {/* Right Half: Two 4-Arrow Sets */}
        <div className="w-full sm:w-1/2 sm:pl-4 flex items-center justify-center gap-4">
          <div className="flex items-center gap-1 sm:gap-1.5">
            {(trial?.arrows1 ?? ['UP', 'RIGHT', 'DOWN', 'LEFT']).map((d, i) => (
              <ArrowGlyph key={`a1-${i}`} dir={d} />
            ))}
          </div>
          <div className="h-6 w-px bg-slate-700/80" />
          <div className="flex items-center gap-1 sm:gap-1.5">
            {(trial?.arrows2 ?? ['UP', 'RIGHT', 'DOWN', 'LEFT']).map((d, i) => (
              <ArrowGlyph key={`a2-${i}`} dir={d} />
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <GameShell
      title="The Switch"
      category="Task Switching"
      backTo="/zap-n"
      accentTone="amber"
      hud={
        <div className="flex items-center gap-4 text-xs font-mono">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 uppercase text-[10px]">Time</span>
            <span
              className={cn(
                'font-bold tabular-nums',
                active && timeLeft <= 10 ? 'text-rose-400 animate-pulse' : 'text-slate-100'
              )}
            >
              {formatClock(active ? timeLeft : duration)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 uppercase text-[10px]">Score</span>
            <span className="font-bold text-amber-400 tabular-nums">{score}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-slate-500 uppercase text-[10px]">PB</span>
            <span className="font-bold text-slate-200 tabular-nums">{pb}</span>
          </div>
        </div>
      }
      footerHint="Controls: Left Arrow (←) = NO · Right Arrow (→) = YES"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Protocol Setup & Chart */}
        <div className="lg:col-span-4 space-y-5">
          <Panel accent="amber" className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-slate-50 uppercase">
                  Protocol Setup
                </h2>
                <p className="text-[11px] text-slate-400">Dual-rule cognitive task switching</p>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 mb-2">
                <span>Session Duration</span>
                <span className="font-mono text-amber-400">{duration}s</span>
              </div>
              <input
                type="range"
                min={30}
                max={120}
                step={30}
                value={duration}
                disabled={active}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDuration(val);
                  setTimeLeft(val);
                }}
                className="terminal-range w-full disabled:opacity-50"
              />
            </div>

            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center font-mono text-xs font-bold text-amber-400 shrink-0">
                  1
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                    Top Box Active
                  </div>
                  <div className="text-xs text-slate-200">
                    Is the math result <strong className="text-amber-400">ODD</strong>?
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center font-mono text-xs font-bold text-amber-400 shrink-0">
                  2
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                    Bottom Box Active
                  </div>
                  <div className="text-xs text-slate-200">
                    Are both arrow sets <strong className="text-amber-400">IDENTICAL</strong>?
                  </div>
                </div>
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              disabled={active}
              onClick={startGame}
              className="w-full bg-amber-600 hover:bg-amber-500 border-amber-500/50 text-slate-950 font-extrabold"
            >
              {active ? (
                'Session Running...'
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  {finished ? 'Run Again' : 'Initialize Session'}
                </>
              )}
            </Button>
          </Panel>

          <Panel className="h-52 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                Reaction Latency (ms)
              </span>
              <span className="text-[10px] font-mono text-amber-400">
                {stats.avgRt > 0 ? `Avg ${stats.avgRt}ms` : '—'}
              </span>
            </div>
            <div className="flex-1 min-h-0">
              {latencies.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={latencies} margin={{ top: 6, right: 6, bottom: 0, left: -20 }}>
                    <defs>
                      <linearGradient id="switchGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(148,163,184,0.08)" vertical={false} />
                    <YAxis
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0c121e',
                        borderColor: '#1e293b',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono',
                      }}
                      formatter={(val: number) => [`${val} ms`, 'RT']}
                      labelFormatter={(idx) => `Trial #${Number(idx) + 1}`}
                    />
                    <Area
                      type="monotone"
                      dataKey="ms"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      fill="url(#switchGrad)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs font-mono text-slate-600">
                  Live response latency will stream here
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Right: Game Stage */}
        <div className="lg:col-span-8">
          <Panel
            className={cn(
              'min-h-[480px] flex flex-col justify-between relative overflow-hidden transition-colors duration-200',
              flash === 'success' && 'bg-emerald-950/25 border-emerald-500/40',
              flash === 'error' && 'bg-rose-950/25 border-rose-500/40'
            )}
          >
            {/* Top Timer Bar */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-slate-800">
              <div
                className="h-full bg-amber-500 transition-all duration-1000 ease-linear"
                style={{ width: `${active ? (timeLeft / duration) * 100 : 100}%` }}
              />
            </div>

            {/* Dual Task Boxes */}
            <div className="flex-1 flex flex-col items-center justify-center gap-6 py-6 max-w-2xl w-full mx-auto">
              {renderTaskBox('top')}
              {renderTaskBox('bottom')}
            </div>

            {/* Response Buttons */}
            <div className="grid grid-cols-2 gap-4 max-w-lg mx-auto w-full pt-2">
              <button
                type="button"
                disabled={!active}
                onClick={() => handleInput(false)}
                className="rounded-xl bg-slate-900 border border-slate-700 border-b-4 border-b-slate-800 hover:border-rose-500/60 hover:bg-slate-800/80 active:translate-y-0.5 disabled:opacity-40 disabled:cursor-not-allowed py-4 px-4 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-center gap-2 text-xl font-black text-white group-hover:text-rose-400 transition-colors">
                  <ArrowLeft className="w-5 h-5" />
                  NO
                </div>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500 mt-1">
                  Even / Different
                </div>
              </button>

              <button
                type="button"
                disabled={!active}
                onClick={() => handleInput(true)}
                className="rounded-xl bg-slate-900 border border-slate-700 border-b-4 border-b-slate-800 hover:border-emerald-500/60 hover:bg-slate-800/80 active:translate-y-0.5 disabled:opacity-40 disabled:cursor-not-allowed py-4 px-4 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-center gap-2 text-xl font-black text-white group-hover:text-emerald-400 transition-colors">
                  YES
                  <ArrowRight className="w-5 h-5" />
                </div>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500 mt-1">
                  Odd / Identical
                </div>
              </button>
            </div>

            {/* Session Summary Overlay */}
            {finished && !active && (
              <div className="absolute inset-0 z-20 bg-[#06090f]/92 backdrop-blur-md flex items-center justify-center p-6">
                <div className="w-full max-w-md rounded-2xl bg-[#0c121e] border border-slate-700 p-7 text-center space-y-5 shadow-2xl">
                  <div>
                    <Badge tone="amber">Session Complete</Badge>
                    <div className="font-mono text-5xl font-black text-white tabular-nums mt-2">
                      {score}
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 mt-1">
                      Correct Responses ({duration}s)
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <MetricTile label="Accuracy" value={`${stats.acc}%`} tone="emerald" />
                    <MetricTile
                      label="Avg RT"
                      value={stats.avgRt > 0 ? `${stats.avgRt}` : '—'}
                      sublabel="ms"
                      tone="sky"
                    />
                    <MetricTile
                      label="Switch Cost"
                      value={
                        stats.switchCost !== null
                          ? `${stats.switchCost >= 0 ? '+' : ''}${stats.switchCost}`
                          : '—'
                      }
                      sublabel="ms"
                      tone="amber"
                    />
                  </div>

                  <Button
                    variant="primary"
                    size="lg"
                    onClick={startGame}
                    className="w-full bg-amber-600 hover:bg-amber-500 border-amber-500/50 text-slate-950 font-extrabold"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Trade Next Session
                  </Button>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </GameShell>
  );
}
