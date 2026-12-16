import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Play,
  RotateCcw,
  Shapes,
  Trophy,
  Zap,
  Flame,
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
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { GameShell, Panel, Button, Badge, MetricTile } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

const ZAPN_PB_KEY = 'qq_zapn_pb_v2';
const SHAPESHIFT_LOGS_KEY = 'shapeshift_logs';
const DURATION_PRESETS = [30, 60, 120, 180] as const;

type ShapeType = 'square' | 'circle';
type SideInput = 'left' | 'right';
type FlashState = 'none' | 'success' | 'error';

interface ShapeShiftLog {
  date: string;
  score: number;
  total: number;
  acc: number; // 0..100
  lat: number; // ms
  duration: number;
  bestStreak: number;
}

interface LatencyPoint {
  idx: number;
  ms: number;
}

interface ShapeShiftTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: LatencyPoint }>;
}

function ShapeShiftTooltip({ active, payload }: ShapeShiftTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-[11px] font-mono shadow-lg">
      <div className="text-[var(--text-muted)] mb-0.5">Input #{pt.idx}</div>
      <div className="text-[var(--text-primary)]">
        Avg Latency: <span className="font-bold text-[var(--tone-emerald)]">{pt.ms} ms</span>
      </div>
    </div>
  );
}

interface LiveStatsRef {
  score: number;
  total: number;
  streak: number;
  bestStreak: number;
  latencies: number[];
  duration: number;
}

function loadShapeShiftPB(): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const val = map.shapeshift;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function saveShapeShiftPB(score: number): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const prev =
    typeof map.shapeshift === 'number' && Number.isFinite(map.shapeshift) ? map.shapeshift : 0;
  if (score > prev) {
    writeLocalJSON(ZAPN_PB_KEY, { ...map, shapeshift: score });
    return score;
  }
  return prev;
}

function randomShape(): ShapeType {
  return Math.random() > 0.5 ? 'square' : 'circle';
}

export function ShapeShiftGamePage() {
  const [duration, setDuration] = useState(60);
  const [phase, setPhase] = useState<'idle' | 'active' | 'complete'>('idle');
  const [timeLeft, setTimeLeft] = useState(60);

  // Stimulus state
  const [currentShape, setCurrentShape] = useState<ShapeType | null>(null);
  const [stimulusId, setStimulusId] = useState(0);
  const [flash, setFlash] = useState<FlashState>('none');
  const [pressedSide, setPressedSide] = useState<SideInput | null>(null);

  // Live metrics
  const [score, setScore] = useState(0);
  const [total, setTotal] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [avgLatency, setAvgLatency] = useState(0);
  const [finalAvgLatency, setFinalAvgLatency] = useState(0);
  const [chartData, setChartData] = useState<LatencyPoint[]>([]);

  // Persisted logs & PB
  const [personalBest, setPersonalBest] = useState<number>(() => loadShapeShiftPB());
  const [logs, setLogs] = useState<ShapeShiftLog[]>(() =>
    readLocalJSON<ShapeShiftLog[]>(SHAPESHIFT_LOGS_KEY, [])
  );

  // Refs for accurate high-frequency timing and clean shutdown
  const phaseRef = useRef<'idle' | 'active' | 'complete'>('idle');
  const currentShapeRef = useRef<ShapeType | null>(null);
  const shapeStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const statsRef = useRef<LiveStatsRef>({
    score: 0,
    total: 0,
    streak: 0,
    bestStreak: 0,
    latencies: [],
    duration: 60,
  });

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

  const spawnNextShape = useCallback(() => {
    const next = randomShape();
    currentShapeRef.current = next;
    shapeStartRef.current = performance.now();
    setCurrentShape(next);
    setStimulusId((id) => id + 1);
  }, []);

  const finishSession = useCallback(() => {
    clearTimers();
    phaseRef.current = 'complete';
    setPhase('complete');
    setPressedSide(null);

    const s = statsRef.current;
    const avgAll =
      s.latencies.length > 0
        ? Math.round(s.latencies.reduce((acc, v) => acc + v, 0) / s.latencies.length)
        : 0;
    const accPct = s.total > 0 ? Math.round((s.score / s.total) * 100) : 100;

    setFinalAvgLatency(avgAll);

    // Persist session log
    const entry: ShapeShiftLog = {
      date: new Date().toLocaleDateString(),
      score: s.score,
      total: s.total,
      acc: accPct,
      lat: avgAll,
      duration: s.duration,
      bestStreak: s.bestStreak,
    };

    const existing = readLocalJSON<ShapeShiftLog[]>(SHAPESHIFT_LOGS_KEY, []);
    const updatedLogs = [...existing, entry].slice(-50);
    writeLocalJSON(SHAPESHIFT_LOGS_KEY, updatedLogs);
    setLogs(updatedLogs);

    // Persist personal best
    setPersonalBest(saveShapeShiftPB(s.score));
  }, [clearTimers]);

  const startGame = useCallback(() => {
    clearTimers();
    const activeDur = duration;

    statsRef.current = {
      score: 0,
      total: 0,
      streak: 0,
      bestStreak: 0,
      latencies: [],
      duration: activeDur,
    };

    setScore(0);
    setTotal(0);
    setStreak(0);
    setBestStreak(0);
    setAvgLatency(0);
    setFinalAvgLatency(0);
    setChartData([]);
    setFlash('none');
    setTimeLeft(activeDur);

    phaseRef.current = 'active';
    setPhase('active');

    spawnNextShape();

    let remaining = activeDur;
    timerRef.current = window.setInterval(() => {
      remaining -= 1;
      setTimeLeft(Math.max(0, remaining));
      if (remaining <= 0) {
        finishSession();
      }
    }, 1000);
  }, [clearTimers, duration, spawnNextShape, finishSession]);

  const triggerFlash = useCallback((kind: FlashState) => {
    setFlash(kind);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlash('none');
      flashTimerRef.current = null;
    }, 180);
  }, []);

  const handleInput = useCallback(
    (side: SideInput) => {
      if (phaseRef.current !== 'active' || !currentShapeRef.current) return;

      const latency = performance.now() - shapeStartRef.current;
      const s = statsRef.current;
      s.total += 1;

      const isCorrect =
        (side === 'left' && currentShapeRef.current === 'square') ||
        (side === 'right' && currentShapeRef.current === 'circle');

      if (isCorrect) {
        s.score += 1;
        s.streak += 1;
        if (s.streak > s.bestStreak) s.bestStreak = s.streak;
        s.latencies.push(latency);
        triggerFlash('success');
      } else {
        s.streak = 0;
        triggerFlash('error');
      }

      const recent = s.latencies.slice(-10);
      const rollingAvg =
        recent.length > 0
          ? Math.round(recent.reduce((acc, v) => acc + v, 0) / recent.length)
          : 0;

      setScore(s.score);
      setTotal(s.total);
      setStreak(s.streak);
      setBestStreak(s.bestStreak);
      setAvgLatency(rollingAvg);

      if (rollingAvg > 0) {
        setChartData((prev) => {
          const next = [...prev, { idx: s.total, ms: rollingAvg }];
          return next.length > 50 ? next.slice(-50) : next;
        });
      }

      spawnNextShape();
    },
    [spawnNextShape, triggerFlash]
  );

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (phaseRef.current !== 'active') return;
      if (e.repeat) return;

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setPressedSide('left');
        handleInput('left');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setPressedSide('right');
        handleInput('right');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        setPressedSide((cur) => (cur === 'left' ? null : cur));
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        setPressedSide((cur) => (cur === 'right' ? null : cur));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleInput]);

  const accuracy = total > 0 ? Math.round((score / total) * 100) : 100;
  const progressPct =
    phase === 'active'
      ? Math.max(0, (timeLeft / statsRef.current.duration) * 100)
      : phase === 'complete'
        ? 0
        : 100;

  const handleDurationSelect = (next: number) => {
    if (phase === 'active') return;
    setDuration(next);
    if (phase === 'idle') setTimeLeft(next);
  };

  return (
    <GameShell
      title="Shape Shift"
      category="Rapid Attention"
      backTo="/zap-n"
      accentTone="emerald"
      maxWidthClass="max-w-6xl"
      hud={
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Timer
            </div>
            <div
              className={cn(
                'font-mono text-base font-extrabold tabular-nums',
                phase === 'active' && timeLeft <= 10
                  ? 'text-[var(--tone-rose)]'
                  : 'text-[var(--text-primary)]'
              )}
            >
              {timeLeft}s
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Avg Latency
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--text-primary)] tabular-nums">
              {phase === 'complete' ? finalAvgLatency : avgLatency}
              <span className="text-xs text-[var(--text-muted)] ml-0.5">ms</span>
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Accuracy
            </div>
            <div
              className={cn(
                'font-mono text-base font-extrabold tabular-nums',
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
          <div className="h-6 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Hits
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--tone-emerald)] tabular-nums">
              {score}
            </div>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">Shortcuts: [← / A] Square • [→ / D] Circle</span>
      }
    >
      <style>{`
        @keyframes stimulus-pop {
          0% { transform: scale(0.86); opacity: 0.65; }
          100% { transform: scale(1); opacity: 1; }
        }
        .animate-stimulus-pop {
          animation: stimulus-pop 0.09s ease-out;
        }
      `}</style>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Sidebar: Protocol Setup & Reaction Telemetry */}
        <div className="lg:col-span-4 space-y-5">
          <Panel accent="emerald">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <Shapes className="w-4 h-4 text-[var(--tone-emerald)]" />
                <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-primary)]">
                  Protocol Setup
                </h2>
              </div>
              <span className="font-mono text-[10px] text-[var(--tone-amber)] font-semibold">
                PB: {personalBest} hits
              </span>
            </div>

            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  <span>Session Duration</span>
                  <span className="text-[var(--tone-emerald)] font-bold">{duration}s</span>
                </div>
                <div className="grid grid-cols-4 gap-2 mb-3">
                  {DURATION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={phase === 'active'}
                      onClick={() => handleDurationSelect(preset)}
                      className={cn(
                        'min-h-[44px] rounded-xl border text-xs font-mono font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                        duration === preset
                          ? 'bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)] border-[var(--tone-emerald-border)]'
                          : 'bg-[var(--bg-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      {preset}s
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={30}
                  max={180}
                  step={30}
                  disabled={phase === 'active'}
                  value={duration}
                  onChange={(e) => handleDurationSelect(Number(e.target.value))}
                  className="terminal-range w-full disabled:opacity-40"
                />
              </div>

              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5">
                <div className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] mb-2.5">
                  Target Logic
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs font-mono font-semibold text-[var(--text-primary)]">
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 bg-[var(--tone-emerald)] rounded-[2px] shrink-0" />
                    <span>Square → LEFT</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 bg-[var(--tone-emerald)] rounded-full shrink-0" />
                    <span>Circle → RIGHT</span>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant="emerald"
                size="lg"
                className="w-full min-h-[44px]"
                disabled={phase === 'active'}
                onClick={startGame}
              >
                {phase === 'active' ? (
                  <>
                    <Zap className="w-4 h-4 animate-pulse" />
                    Session Running ({timeLeft}s)
                  </>
                ) : phase === 'complete' ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    Run Another Session
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    Initialize Session
                  </>
                )}
              </Button>
            </div>
          </Panel>

          {/* Reaction Speed Chart */}
          <Panel>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Reaction Speed (Rolling 10)
              </h3>
              <Badge tone="emerald">
                <Flame className="w-3 h-3" />
                Streak {streak}
              </Badge>
            </div>
            <div className="h-32 w-full">
              {chartData.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                    <YAxis
                      stroke="var(--text-muted)"
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<ShapeShiftTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="ms"
                      stroke="var(--tone-emerald)"
                      fill="var(--tone-emerald-soft)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                  Start session to track reaction latency
                </div>
              )}
            </div>
          </Panel>

          {/* Recent Session Logs */}
          {logs.length > 0 && (
            <Panel padded={false} className="p-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  <History className="w-3.5 h-3.5" />
                  Recent Logs
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  {logs.length} saved
                </span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {[...logs]
                  .reverse()
                  .slice(0, 5)
                  .map((item, idx) => (
                    <div
                      key={`${item.date}-${idx}`}
                      className="flex items-center justify-between rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3 py-1.5 font-mono text-[11px] tabular-nums"
                    >
                      <span className="text-[var(--tone-emerald)] font-bold">
                        {item.score} hits
                      </span>
                      <span className="text-[var(--text-secondary)]">{item.acc}%</span>
                      <span className="text-[var(--tone-sky)]">{item.lat}ms</span>
                      <span className="text-[var(--text-muted)]">{item.duration}s</span>
                    </div>
                  ))}
              </div>
            </Panel>
          )}
        </div>

        {/* Right Stage: High-Frequency Stimulus Arena */}
        <div
          className={cn(
            'lg:col-span-8 flex flex-col',
            phase !== 'idle' && 'order-first lg:order-none'
          )}
        >
          <Panel
            padded={false}
            className={cn(
              'flex-1 flex flex-col justify-between min-h-[420px] sm:min-h-[520px] relative overflow-hidden transition-colors duration-150',
              flash === 'success' &&
                'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)]',
              flash === 'error' && 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
            )}
          >
            {/* Top Linear Progress Bar */}
            <div className="h-1.5 w-full bg-[var(--bg-inset)] overflow-hidden">
              <div
                style={{ width: `${progressPct}%` }}
                className={cn(
                  'h-full transition-all duration-1000 ease-linear',
                  timeLeft <= 10 && phase === 'active'
                    ? 'bg-[var(--tone-rose)]'
                    : 'bg-[var(--tone-emerald)]'
                )}
              />
            </div>

            <div className="flex-1 flex flex-col justify-between p-4 sm:p-6 lg:p-8">
              {/* Stage Telemetry Header */}
              <div className="flex items-center justify-between">
                <Badge
                  tone={phase === 'active' ? 'emerald' : phase === 'complete' ? 'amber' : 'neutral'}
                >
                  {phase === 'active'
                    ? 'LIVE STIMULUS'
                    : phase === 'complete'
                      ? 'SESSION COMPLETE'
                      : 'STANDBY'}
                </Badge>
                <div className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                  Streak: <span className="text-[var(--tone-emerald)] font-bold">{streak}</span>
                  <span className="text-[var(--border-strong)] mx-2">|</span>
                  Best: <span className="text-[var(--tone-amber)] font-bold">{bestStreak}</span>
                </div>
              </div>

              {/* Center Stimulus or Summary */}
              <div className="flex-1 flex items-center justify-center py-6 sm:py-8">
                {phase === 'idle' && (
                  <div className="text-center max-w-sm">
                    <div className="flex items-center justify-center gap-6 mb-5 opacity-80">
                      <div className="w-12 h-12 bg-[var(--tone-emerald)] rounded-sm shadow-[0_0_24px_var(--tone-emerald-soft)]" />
                      <div className="w-12 h-12 bg-[var(--tone-emerald)] rounded-full shadow-[0_0_24px_var(--tone-emerald-soft)]" />
                    </div>
                    <div className="font-mono text-sm text-[var(--text-secondary)] mb-2">
                      Waiting for initialization...
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Press{' '}
                      <strong className="text-[var(--text-primary)]">Initialize Session</strong> to
                      start the {duration}s rapid-attention sprint.
                    </p>
                  </div>
                )}

                {phase === 'active' && currentShape && (
                  <div key={stimulusId} className="animate-stimulus-pop">
                    {currentShape === 'square' ? (
                      <div className="w-32 h-32 sm:w-36 sm:h-36 bg-[var(--tone-emerald)] rounded-sm shadow-[0_0_40px_var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)]" />
                    ) : (
                      <div className="w-32 h-32 sm:w-36 sm:h-36 bg-[var(--tone-emerald)] rounded-full shadow-[0_0_40px_var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)]" />
                    )}
                  </div>
                )}

                {phase === 'complete' && (
                  <div className="w-full max-w-xl text-center">
                    <div className="w-12 h-12 rounded-xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] text-[var(--tone-amber)] flex items-center justify-center mx-auto mb-3">
                      <Trophy className="w-6 h-6" />
                    </div>
                    <h2 className="font-editorial text-2xl font-semibold text-[var(--text-primary)] tracking-tight mb-1">
                      Session Complete
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mb-6">
                      Logged to local telemetry • {statsRef.current.duration}s rapid-attention run
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 text-left">
                      <MetricTile
                        label="Correct Hits"
                        value={score}
                        sublabel={`/ ${total}`}
                        tone="emerald"
                      />
                      <MetricTile label="Accuracy" value={`${accuracy}%`} tone="sky" />
                      <MetricTile
                        label="Avg Latency"
                        value={`${finalAvgLatency}`}
                        sublabel="MS"
                        tone="violet"
                      />
                      <MetricTile
                        label="Best Streak"
                        value={bestStreak}
                        sublabel={`PB ${personalBest}`}
                        tone="amber"
                      />
                    </div>

                    <Button
                      type="button"
                      variant="emerald"
                      size="lg"
                      className="min-h-[44px]"
                      onClick={startGame}
                    >
                      <RotateCcw className="w-4 h-4" />
                      Run Again
                    </Button>
                  </div>
                )}
              </div>

              {/* Directional Input Keys */}
              <div className="grid grid-cols-2 gap-3 sm:gap-8 max-w-xl mx-auto w-full">
                <button
                  type="button"
                  disabled={phase !== 'active'}
                  onClick={() => handleInput('left')}
                  className={cn(
                    'min-h-[84px] rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] border-b-4 p-4 sm:p-5 text-center transition-all select-none cursor-pointer touch-manipulation',
                    'hover:bg-[var(--bg-surface-hover)] hover:border-[var(--tone-emerald-border)] active:translate-y-0.5 active:border-b',
                    pressedSide === 'left' &&
                      'translate-y-0.5 border-b border-[var(--tone-emerald)] bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)]',
                    phase !== 'active' && 'opacity-45 cursor-not-allowed'
                  )}
                >
                  <div className="flex items-center justify-center gap-3 mb-2">
                    <ArrowLeft className="w-6 h-6 text-[var(--tone-emerald)]" />
                    <div className="w-5 h-5 bg-[var(--tone-emerald)] rounded-[2px]" />
                  </div>
                  <div className="text-xs font-extrabold uppercase tracking-[0.18em] text-[var(--text-primary)]">
                    Square
                  </div>
                  <div className="hidden sm:block text-[10px] font-mono text-[var(--text-muted)] mt-1">
                    [Left Arrow / A]
                  </div>
                </button>

                <button
                  type="button"
                  disabled={phase !== 'active'}
                  onClick={() => handleInput('right')}
                  className={cn(
                    'min-h-[84px] rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] border-b-4 p-4 sm:p-5 text-center transition-all select-none cursor-pointer touch-manipulation',
                    'hover:bg-[var(--bg-surface-hover)] hover:border-[var(--tone-emerald-border)] active:translate-y-0.5 active:border-b',
                    pressedSide === 'right' &&
                      'translate-y-0.5 border-b border-[var(--tone-emerald)] bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)]',
                    phase !== 'active' && 'opacity-45 cursor-not-allowed'
                  )}
                >
                  <div className="flex items-center justify-center gap-3 mb-2">
                    <div className="w-5 h-5 bg-[var(--tone-emerald)] rounded-full" />
                    <ArrowRight className="w-6 h-6 text-[var(--tone-emerald)]" />
                  </div>
                  <div className="text-xs font-extrabold uppercase tracking-[0.18em] text-[var(--text-primary)]">
                    Circle
                  </div>
                  <div className="hidden sm:block text-[10px] font-mono text-[var(--text-muted)] mt-1">
                    [Right Arrow / D]
                  </div>
                </button>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </GameShell>
  );
}
