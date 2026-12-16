import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Gauge,
  Heart,
  Play,
  RotateCcw,
  Trophy,
  TrendingUp,
  AlertOctagon,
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
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchGameScores,
  saveGameScore,
  readLocalJSON,
  writeLocalJSON,
} from '@/lib/storage';
import type { GameScore } from '@/types';
import { cn } from '@/lib/cn';

type DialStatus = 'hold' | 'profit' | 'danger' | 'crashed';

interface ActiveDial {
  id: number;
  ticker: string;
  x: number;
  y: number;
  progress: number;
  speed: number;
  status: DialStatus;
  penaltyFlash: boolean;
}

interface FloatingTag {
  id: number;
  x: number;
  y: number;
  text: string;
  positive: boolean;
}

const TICKERS = ['AAPL', 'TSLA', 'NVDA', 'AMZN', 'MSFT', 'META', 'AMD', 'GME', 'UBER', 'SPY'];
const CIRCUMFERENCE = 2 * Math.PI * 52; // ~326.73
const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

function getResponsiveDialSize(): number {
  if (typeof window === 'undefined') return 116;
  return window.innerWidth < 640 ? 92 : 116;
}

interface StockChartPoint {
  run: string;
  profit: number;
  duration: number;
}

interface StockTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: StockChartPoint }>;
}

function StockMasterTooltip({ active, payload }: StockTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-[11px] font-mono shadow-lg">
      <div className="text-[var(--text-muted)] mb-0.5">Session {pt.run}</div>
      <div className="text-[var(--text-primary)]">
        Net Profit:{' '}
        <span
          className={cn(
            'font-bold',
            pt.profit >= 0 ? 'text-[var(--tone-sky)]' : 'text-[var(--tone-rose)]'
          )}
        >
          ${pt.profit}
        </span>
      </div>
    </div>
  );
}

function readStockMasterPB(): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  return typeof existing.stockmaster === 'number' ? existing.stockmaster : 0;
}

function updateStockMasterPB(score: number): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  const best =
    typeof existing.stockmaster === 'number' ? Math.max(existing.stockmaster, score) : score;
  writeLocalJSON(ZAPN_PB_KEY, { ...existing, stockmaster: best });
  return best;
}

const SPEED_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Slow',
  2: 'Normal',
  3: 'Fast',
};

export function StockMasterGamePage() {
  const { user } = useAuth();

  // Configurable parameters (matching _legacy/stockmaster.html)
  const [duration, setDuration] = useState(60);
  const [speedLevel, setSpeedLevel] = useState<1 | 2 | 3>(2);
  const [maxLives, setMaxLives] = useState(3);

  // Live session UI state
  const [phase, setPhase] = useState<'setup' | 'playing' | 'gameover'>('setup');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [trades, setTrades] = useState(0);
  const [misses, setMisses] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [dials, setDials] = useState<ActiveDial[]>([]);
  const [floats, setFloats] = useState<FloatingTag[]>([]);
  const [pb, setPb] = useState<number>(() => readStockMasterPB());
  const [history, setHistory] = useState<GameScore[]>([]);
  const [dialSize, setDialSize] = useState<number>(getResponsiveDialSize);

  // Refs for RAF loop & cleanup
  const playAreaRef = useRef<HTMLDivElement | null>(null);
  const dialSizeRef = useRef<number>(dialSize);
  const isPlayingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const timeoutsRef = useRef<number[]>([]);
  const lastFrameRef = useRef<number>(0);
  const lastSpawnRef = useRef<number>(0);
  const dialIdRef = useRef(1);
  const floatIdRef = useRef(1);

  const dialsRef = useRef<ActiveDial[]>([]);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const tradesRef = useRef(0);
  const missesRef = useRef(0);
  const timeLeftRef = useRef(60);
  const baseSpawnRateRef = useRef(2000);
  const durationRef = useRef(60);
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user]);

  useEffect(() => {
    const onResize = () => {
      const next = getResponsiveDialSize();
      dialSizeRef.current = next;
      setDialSize(next);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    let active = true;
    fetchGameScores('stock-master', user?.id ?? null).then((rows) => {
      if (!active) return;
      setHistory(rows);
      if (rows.length > 0) {
        const maxHistory = Math.max(...rows.map((r) => r.score));
        setPb(updateStockMasterPB(maxHistory));
      }
    });
    return () => {
      active = false;
    };
  }, [user]);

  const clearScheduled = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    for (const t of timeoutsRef.current) {
      window.clearTimeout(t);
    }
    timeoutsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      isPlayingRef.current = false;
      clearScheduled();
    };
  }, [clearScheduled]);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current = timeoutsRef.current.filter((x) => x !== id);
      fn();
    }, ms);
    timeoutsRef.current.push(id);
  }, []);

  const pushFloat = useCallback(
    (x: number, y: number, text: string, positive: boolean) => {
      const id = floatIdRef.current++;
      setFloats((prev) => [...prev, { id, x, y, text, positive }]);
      scheduleTimeout(() => {
        setFloats((prev) => prev.filter((f) => f.id !== id));
      }, 750);
    },
    [scheduleTimeout]
  );

  const endGame = useCallback(() => {
    if (!isPlayingRef.current) return;
    isPlayingRef.current = false;
    clearScheduled();
    setPhase('gameover');

    const finalScore = scoreRef.current;
    const runDuration = durationRef.current;
    setPb(updateStockMasterPB(finalScore));

    saveGameScore('stock-master', userIdRef.current, finalScore, runDuration)
      .then((entry) => {
        setHistory((prev) => [...prev, entry].slice(-100));
      })
      .catch((err) => {
        console.error('Failed to persist StockMaster score:', err);
      });
  }, [clearScheduled]);

  const spawnDial = useCallback(() => {
    const container = playAreaRef.current;
    const width = container?.clientWidth ?? 640;
    const height = container?.clientHeight ?? 420;
    const size = dialSizeRef.current;
    const pad = size < 100 ? 12 : 18;
    const maxX = Math.max(pad, width - size - pad);
    const maxY = Math.max(pad, height - size - pad);

    // Attempt a few candidate spots to minimize overlap with existing dials
    let bestX = pad + Math.random() * (maxX - pad);
    let bestY = pad + Math.random() * (maxY - pad);
    let bestDist = -1;

    for (let attempt = 0; attempt < 8; attempt++) {
      const cx = pad + Math.random() * (maxX - pad);
      const cy = pad + Math.random() * (maxY - pad);
      let minDist = Infinity;
      for (const d of dialsRef.current) {
        const dist = Math.hypot(d.x - cx, d.y - cy);
        if (dist < minDist) minDist = dist;
      }
      if (minDist > size + 16) {
        bestX = cx;
        bestY = cy;
        break;
      }
      if (minDist > bestDist) {
        bestDist = minDist;
        bestX = cx;
        bestY = cy;
      }
    }

    const ticker = TICKERS[Math.floor(Math.random() * TICKERS.length)];
    const speed = 0.3 + Math.random() * 0.5; // % per 60Hz frame (legacy formula)

    const newDial: ActiveDial = {
      id: dialIdRef.current++,
      ticker,
      x: bestX,
      y: bestY,
      progress: 0,
      speed,
      status: 'hold',
      penaltyFlash: false,
    };

    dialsRef.current = [...dialsRef.current, newDial];
  }, []);

  const handleInteract = useCallback(
    (id: number) => {
      if (!isPlayingRef.current) return;
      const idx = dialsRef.current.findIndex((d) => d.id === id);
      if (idx === -1) return;

      const target = dialsRef.current[idx];
      if (target.status === 'crashed') return;

      const halfSize = dialSizeRef.current / 2;

      if (target.status === 'hold') {
        scoreRef.current -= 50;
        setScore(scoreRef.current);
        pushFloat(target.x + halfSize, target.y, '-$50', false);
        dialsRef.current = dialsRef.current.map((d) =>
          d.id === id ? { ...d, penaltyFlash: true } : d
        );
        setDials([...dialsRef.current]);
        scheduleTimeout(() => {
          dialsRef.current = dialsRef.current.map((d) =>
            d.id === id ? { ...d, penaltyFlash: false } : d
          );
          setDials([...dialsRef.current]);
        }, 140);
      } else {
        // Exact legacy payout: floor(progress * 2), and 1.5x bonus in danger zone (>85)
        let val = Math.floor(target.progress * 2);
        if (target.status === 'danger') {
          val = Math.floor(val * 1.5);
        }
        scoreRef.current += val;
        tradesRef.current += 1;
        setScore(scoreRef.current);
        setTrades(tradesRef.current);
        pushFloat(target.x + halfSize, target.y, `+$${val}`, true);

        dialsRef.current = dialsRef.current.filter((d) => d.id !== id);
        setDials([...dialsRef.current]);
      }
    },
    [pushFloat, scheduleTimeout]
  );

  // Spacebar executes highest-progress ready dial (or highest-progress dial)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPlayingRef.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const active = dialsRef.current.filter((d) => d.status !== 'crashed');
        if (active.length === 0) return;
        const ready = active.filter((d) => d.status === 'danger' || d.status === 'profit');
        const pool = ready.length > 0 ? ready : active;
        const best = pool.reduce((a, b) => (b.progress > a.progress ? b : a));
        handleInteract(best.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleInteract]);

  const gameLoop = useCallback(
    (timestamp: number) => {
      if (!isPlayingRef.current) return;

      if (lastFrameRef.current === 0) {
        lastFrameRef.current = timestamp;
      }
      // Delta-normalize relative to 60fps (16.67ms) so high-refresh displays match legacy speed
      const dt = Math.min(50, timestamp - lastFrameRef.current);
      const frameScale = dt / 16.6667;
      lastFrameRef.current = timestamp;

      // Dynamic spawn rate acceleration (exact legacy thresholds)
      let currentSpawnRate = baseSpawnRateRef.current;
      if (timeLeftRef.current < 30) currentSpawnRate *= 0.7;
      if (timeLeftRef.current < 10) currentSpawnRate *= 0.5;

      if (lastSpawnRef.current === 0 || timestamp - lastSpawnRef.current > currentSpawnRate) {
        spawnDial();
        lastSpawnRef.current = timestamp;
      }

      // Advance dials and process crashes
      let crashedNow = 0;
      const crashedIds: number[] = [];

      const updated: ActiveDial[] = dialsRef.current.map((d) => {
        if (d.status === 'crashed') return d;
        const nextProgress = d.progress + d.speed * frameScale;
        if (nextProgress >= 100) {
          crashedNow += 1;
          crashedIds.push(d.id);
          return { ...d, progress: 100, status: 'crashed' as DialStatus };
        }
        const nextStatus: DialStatus =
          nextProgress > 85 ? 'danger' : nextProgress > 40 ? 'profit' : 'hold';
        return { ...d, progress: nextProgress, status: nextStatus };
      });

      dialsRef.current = updated;
      setDials(updated);

      if (crashedNow > 0) {
        livesRef.current = Math.max(0, livesRef.current - crashedNow);
        missesRef.current += crashedNow;
        setLives(livesRef.current);
        setMisses(missesRef.current);

        for (const cid of crashedIds) {
          scheduleTimeout(() => {
            dialsRef.current = dialsRef.current.filter((d) => d.id !== cid);
            setDials([...dialsRef.current]);
          }, 500);
        }

        if (livesRef.current <= 0) {
          endGame();
          return;
        }
      }

      rafRef.current = window.requestAnimationFrame(gameLoop);
    },
    [spawnDial, scheduleTimeout, endGame]
  );

  const startGame = useCallback(() => {
    clearScheduled();

    durationRef.current = duration;
    baseSpawnRateRef.current = speedLevel === 1 ? 3000 : speedLevel === 3 ? 1200 : 2000;
    scoreRef.current = 0;
    livesRef.current = maxLives;
    tradesRef.current = 0;
    missesRef.current = 0;
    timeLeftRef.current = duration;
    dialsRef.current = [];
    lastFrameRef.current = 0;
    lastSpawnRef.current = 0;
    isPlayingRef.current = true;

    setScore(0);
    setLives(maxLives);
    setTrades(0);
    setMisses(0);
    setTimeLeft(duration);
    setDials([]);
    setFloats([]);
    setPhase('playing');

    timerRef.current = window.setInterval(() => {
      timeLeftRef.current -= 1;
      setTimeLeft(timeLeftRef.current);
      if (timeLeftRef.current <= 0) {
        endGame();
      }
    }, 1000);

    rafRef.current = window.requestAnimationFrame(gameLoop);
  }, [clearScheduled, duration, speedLevel, maxLives, endGame, gameLoop]);

  const chartData = useMemo(
    () =>
      history.slice(-20).map((entry, i) => ({
        run: `#${i + 1}`,
        profit: entry.score,
        duration: entry.speed,
      })),
    [history]
  );

  return (
    <GameShell
      title="Stock Master"
      category="Execution Timing"
      backTo="/zap-n"
      accentTone="cyan"
      hud={
        <div className="flex items-center gap-3 sm:gap-4 text-xs font-mono">
          <div className="flex items-center gap-1" title="Lives Remaining">
            {phase === 'playing' ? (
              lives > 0 ? (
                <div className="flex items-center gap-0.5 text-[var(--tone-rose)]">
                  {Array.from({ length: Math.min(lives, 5) }).map((_, i) => (
                    <Heart key={i} className="w-3.5 h-3.5 fill-current" />
                  ))}
                  {lives > 5 && <span className="ml-0.5 font-bold">+{lives - 5}</span>}
                </div>
              ) : (
                <span className="text-[var(--tone-rose)] font-bold">0</span>
              )
            ) : (
              <span className="text-[var(--text-muted)]">
                <Trophy className="w-3.5 h-3.5 text-[var(--tone-amber)] inline mr-1" />
                PB <strong className="text-[var(--tone-amber)]">${pb}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">Time</span>
            <span
              className={cn(
                'font-bold tabular-nums',
                phase === 'playing' && timeLeft <= 10
                  ? 'text-[var(--tone-rose)] animate-pulse'
                  : 'text-[var(--text-primary)]'
              )}
            >
              {phase === 'playing' ? timeLeft : duration}s
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">PnL</span>
            <span
              className={cn(
                'font-bold tabular-nums',
                score >= 0 ? 'text-[var(--tone-sky)]' : 'text-[var(--tone-rose)]'
              )}
            >
              ${score}
            </span>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Click dials in SELL (40–85%) or RISK! (85–99%, 1.5× bonus) · Spacebar executes top ready
          dial · Avoid HOLD (-$50) &amp; CRASH (-1 life)
        </span>
      }
    >
      {/* Main Arena */}
      <Panel
        padded={false}
        accent="cyan"
        className="relative h-[510px] sm:h-[540px] overflow-hidden select-none bg-[var(--bg-inset)]"
      >
        {/* Subtle terminal grid overlay inside play area */}
        <div className="absolute inset-0 bg-terminal-grid pointer-events-none" />

        {/* Live Play Area */}
        <div
          ref={playAreaRef}
          className={cn('absolute inset-0 overflow-hidden', phase === 'playing' && 'touch-none')}
        >
          {dials.map((dial) => {
            const dashOffset = CIRCUMFERENCE - (dial.progress / 100) * CIRCUMFERENCE;
            const ringColor =
              dial.status === 'danger'
                ? 'var(--tone-rose)'
                : dial.status === 'profit'
                  ? 'var(--tone-emerald)'
                  : 'var(--tone-sky)';

            return (
              <button
                key={dial.id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleInteract(dial.id);
                }}
                style={{
                  left: `${dial.x}px`,
                  top: `${dial.y}px`,
                  width: `${dialSize}px`,
                  height: `${dialSize}px`,
                }}
                className={cn(
                  'absolute rounded-full border-4 shadow-lg flex items-center justify-center transition-transform duration-75 cursor-pointer hover:scale-105 active:scale-95 touch-none select-none',
                  dial.status === 'crashed'
                    ? 'border-[var(--tone-rose)] bg-rose-600 text-white'
                    : dial.status === 'danger'
                      ? 'bg-[var(--bg-elevated)] border-[var(--tone-rose)] shadow-[0_0_24px_var(--tone-rose-soft)]'
                      : dial.status === 'profit'
                        ? 'bg-[var(--bg-elevated)] border-[var(--tone-emerald)] shadow-[0_0_20px_var(--tone-emerald-soft)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-strong)]',
                  dial.penaltyFlash && 'scale-95 opacity-75 border-[var(--tone-rose)]'
                )}
              >
                {dial.status === 'crashed' ? (
                  <div className="flex flex-col items-center text-white">
                    <AlertOctagon className="w-5 h-5 sm:w-6 sm:h-6 mb-0.5" />
                    <span className="font-mono text-[11px] sm:text-xs font-black tracking-widest">
                      CRASH
                    </span>
                  </div>
                ) : (
                  <div className="relative w-full h-full">
                    <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                      {/* Base Track */}
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        stroke="var(--border-strong)"
                        strokeWidth="8"
                      />
                      {/* Optimal Sell Zone Hint Arc (40%..85%) */}
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        stroke="var(--tone-emerald)"
                        strokeWidth="8"
                        strokeDasharray={`${CIRCUMFERENCE * 0.45} ${CIRCUMFERENCE}`}
                        strokeDashoffset={-CIRCUMFERENCE * 0.4}
                        opacity={0.25}
                      />
                      {/* Active Progress Ring */}
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="8"
                        strokeDasharray={CIRCUMFERENCE}
                        strokeDashoffset={dashOffset}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="font-mono text-[11px] sm:text-xs font-black tracking-wider sm:tracking-widest text-[var(--text-primary)]">
                        {dial.ticker}
                      </span>
                      <span
                        className={cn(
                          'text-[9px] sm:text-[10px] font-bold uppercase tracking-wider mt-0.5',
                          dial.status === 'danger'
                            ? 'text-[var(--tone-rose)] animate-pulse'
                            : dial.status === 'profit'
                              ? 'text-[var(--tone-emerald)]'
                              : 'text-[var(--text-muted)]'
                        )}
                      >
                        {dial.status === 'danger'
                          ? 'RISK!'
                          : dial.status === 'profit'
                            ? 'SELL'
                            : 'HOLD'}
                      </span>
                      <span className="font-mono text-[9px] text-[var(--text-muted)] tabular-nums">
                        {Math.floor(dial.progress)}%
                      </span>
                    </div>
                  </div>
                )}
              </button>
            );
          })}

          {/* Floating PnL Callouts */}
          {floats.map((f) => (
            <div
              key={f.id}
              style={{ left: `${f.x}px`, top: `${f.y}px` }}
              className={cn(
                'absolute -translate-x-1/2 -translate-y-4 pointer-events-none font-mono text-lg font-black z-30 transition-all duration-500',
                f.positive ? 'text-[var(--tone-emerald)]' : 'text-[var(--tone-rose)]'
              )}
            >
              {f.text}
            </div>
          ))}
        </div>

        {/* Setup Overlay */}
        {phase === 'setup' && (
          <div className="absolute inset-0 z-20 bg-[var(--bg-overlay)] backdrop-blur-md flex items-center justify-center p-4 sm:p-5 overflow-y-auto">
            <div className="w-full max-w-md rounded-2xl glass-modal p-5 sm:p-6 space-y-4 sm:space-y-5">
              <div className="text-center">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[var(--tone-sky-soft)] border border-[var(--tone-sky-border)] text-[var(--tone-sky)] mb-2.5">
                  <Gauge className="w-6 h-6" />
                </div>
                <h2 className="font-editorial text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
                  Execution Setup
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Tap dials in SELL (40–85%) or RISK! (85–99%, 1.5×). Avoid HOLD (-$50) &amp; CRASH.
                </p>
              </div>

              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-4 space-y-4">
                <div>
                  <div className="flex justify-between text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-2">
                    <span>Session Duration</span>
                    <span className="font-mono text-[var(--tone-sky)]">{duration}s</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={300}
                    step={30}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="terminal-range w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-2">
                    <span>Market Volatility (Speed)</span>
                    <span className="font-mono text-[var(--tone-sky)]">
                      {SPEED_LABELS[speedLevel]}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={1}
                    value={speedLevel}
                    onChange={(e) => setSpeedLevel(Number(e.target.value) as 1 | 2 | 3)}
                    className="terminal-range w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-2">
                    <span>Max Risk (Lives)</span>
                    <span className="font-mono text-[var(--tone-rose)]">{maxLives}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={maxLives}
                    onChange={(e) => setMaxLives(Number(e.target.value))}
                    className="terminal-range w-full"
                  />
                </div>
              </div>

              <Button
                variant="primary"
                size="lg"
                onClick={startGame}
                className="w-full min-h-[44px]"
              >
                <Play className="w-4 h-4" />
                Start Trading
              </Button>
            </div>
          </div>
        )}

        {/* Game Over Overlay */}
        {phase === 'gameover' && (
          <div className="absolute inset-0 z-20 bg-[var(--bg-overlay)] backdrop-blur-md flex items-center justify-center p-4 sm:p-5 overflow-y-auto">
            <div className="w-full max-w-sm rounded-2xl glass-modal p-6 sm:p-7 text-center space-y-5">
              <div>
                <Badge tone={lives <= 0 ? 'rose' : 'cyan'}>
                  {lives <= 0 ? 'Risk Limit Breached' : 'Session Complete'}
                </Badge>
                <h2 className="font-editorial text-2xl font-semibold text-[var(--text-primary)] mt-2">
                  Market Closed
                </h2>
              </div>

              <div>
                <div
                  className={cn(
                    'font-mono text-5xl font-black tabular-nums',
                    score >= 0 ? 'text-[var(--tone-sky)]' : 'text-[var(--tone-rose)]'
                  )}
                >
                  ${score}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] mt-1">
                  Net Profit
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <MetricTile label="Trades" value={trades} tone="emerald" />
                <MetricTile
                  label="Crashes"
                  value={misses}
                  tone={misses > 0 ? 'rose' : 'default'}
                />
              </div>

              <div className="flex flex-col gap-2.5">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={startGame}
                  className="w-full min-h-[44px]"
                >
                  <RotateCcw className="w-4 h-4" />
                  Trade Again
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setPhase('setup')}
                  className="w-full min-h-[44px]"
                >
                  Adjust Parameters
                </Button>
              </div>
            </div>
          </div>
        )}
      </Panel>

      {/* Score History Chart & Recent Runs */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Panel className="lg:col-span-7 h-56 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-3.5 h-3.5 text-[var(--tone-sky)]" />
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                PnL History
              </span>
            </div>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">
              {history.length} recorded {history.length === 1 ? 'session' : 'sessions'}
            </span>
          </div>
          <div className="flex-1 min-h-0">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 6, right: 8, bottom: 0, left: -16 }}>
                  <defs>
                    <linearGradient id="stockGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--tone-sky)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--tone-sky)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                  <YAxis
                    stroke="var(--text-muted)"
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<StockMasterTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="profit"
                    stroke="var(--tone-sky)"
                    strokeWidth={2}
                    fill="url(#stockGrad)"
                    dot={{ r: 3, fill: 'var(--tone-sky)' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                Complete a session to track execution PnL over time
              </div>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-5 h-56 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                Recent Executions
              </span>
            </div>
            <Badge tone="cyan">PB ${pb}</Badge>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {history.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                No past sessions logged
              </div>
            ) : (
              [...history]
                .reverse()
                .slice(0, 12)
                .map((row, idx) => (
                  <div
                    key={`${row.played_at}-${idx}`}
                    className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3 py-2 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">
                        {new Date(row.played_at).toLocaleDateString()} · {row.speed}s
                      </div>
                    </div>
                    <span
                      className={cn(
                        'font-mono text-sm font-bold tabular-nums',
                        row.score >= 0 ? 'text-[var(--tone-sky)]' : 'text-[var(--tone-rose)]'
                      )}
                    >
                      ${row.score}
                    </span>
                  </div>
                ))
            )}
          </div>
        </Panel>
      </div>
    </GameShell>
  );
}
