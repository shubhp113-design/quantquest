import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  PiggyBank,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Flag,
  AlertTriangle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  YAxis,
  Cell,
  Tooltip,
} from 'recharts';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { GameShell, Panel, Button, Badge, MetricTile } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

interface BalloonHistoryItem {
  round: number;
  pumps: number;
  value: number;
  success: boolean;
}

interface ActiveConfig {
  maxVol: number;
  valuePerPump: number;
  maxRounds: number; // 0 = unlimited
}

function loadBalloonPB(): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const val = map.balloon;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function saveBalloonPB(equity: number): number {
  const rounded = Number(equity.toFixed(2));
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const prev = typeof map.balloon === 'number' && Number.isFinite(map.balloon) ? map.balloon : 0;
  if (rounded > prev) {
    writeLocalJSON(ZAPN_PB_KEY, { ...map, balloon: rounded });
    return rounded;
  }
  return prev;
}

function rollPopLimit(maxVol: number): number {
  return Math.floor(Math.random() * maxVol) + 2;
}

function BalloonChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: BalloonHistoryItem }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-xs font-mono">
      <div className="text-[var(--text-muted)] mb-0.5">Round {row.round}</div>
      <div className="font-semibold text-[var(--text-primary)]">
        {row.pumps} pumps (
        <span className={row.success ? 'text-[var(--tone-sky)]' : 'text-[var(--tone-rose)]'}>
          {row.success ? `$${row.value.toFixed(2)}` : 'POPPED'}
        </span>
        )
      </div>
    </div>
  );
}

export function BalloonGamePage() {
  // Draft configuration controls
  const [draftMaxVol, setDraftMaxVol] = useState(32);
  const [draftValuePerPump, setDraftValuePerPump] = useState(0.05);
  const [draftMaxRounds, setDraftMaxRounds] = useState(20);

  // Active session config
  const [config, setConfig] = useState<ActiveConfig>({
    maxVol: 32,
    valuePerPump: 0.05,
    maxRounds: 20,
  });

  // Session state
  const [equity, setEquity] = useState(0);
  const [personalBest, setPersonalBest] = useState<number>(() => loadBalloonPB());
  const [history, setHistory] = useState<BalloonHistoryItem[]>([]);
  const [sessionEnded, setSessionEnded] = useState(false);

  // Current round state
  const [roundNumber, setRoundNumber] = useState(1);
  const [pumps, setPumps] = useState(0);
  const [currentWager, setCurrentWager] = useState(0);
  const [popLimit, setPopLimit] = useState<number>(() => rollPopLimit(32));
  const [roundActive, setRoundActive] = useState(true);
  const [isPopped, setIsPopped] = useState(false);
  const [isShaking, setIsShaking] = useState(false);

  // Timers for cleanup
  const popTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (popTimerRef.current !== null) {
      window.clearTimeout(popTimerRef.current);
      popTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const startNextRound = useCallback(
    (nextNum: number, activeCfg: ActiveConfig) => {
      if (activeCfg.maxRounds > 0 && nextNum > activeCfg.maxRounds) {
        setRoundActive(false);
        setIsPopped(false);
        setSessionEnded(true);
        return;
      }
      setRoundNumber(nextNum);
      setPumps(0);
      setCurrentWager(0);
      setPopLimit(rollPopLimit(activeCfg.maxVol));
      setIsPopped(false);
      setRoundActive(true);
    },
    []
  );

  const startNewSession = useCallback(
    (override?: ActiveConfig) => {
      clearTimers();
      const nextCfg: ActiveConfig = override ?? {
        maxVol: draftMaxVol,
        valuePerPump: draftValuePerPump,
        maxRounds: draftMaxRounds,
      };
      setConfig(nextCfg);
      setEquity(0);
      setHistory([]);
      setSessionEnded(false);
      setRoundNumber(1);
      setPumps(0);
      setCurrentWager(0);
      setPopLimit(rollPopLimit(nextCfg.maxVol));
      setIsPopped(false);
      setIsShaking(false);
      setRoundActive(true);
    },
    [clearTimers, draftMaxVol, draftValuePerPump, draftMaxRounds]
  );

  const handlePump = useCallback(() => {
    if (!roundActive || sessionEnded) return;

    if (pumps + 1 >= popLimit) {
      // Balloon pops!
      setRoundActive(false);
      setIsPopped(true);
      const entry: BalloonHistoryItem = {
        round: roundNumber,
        pumps,
        value: 0,
        success: false,
      };
      setHistory((prev) => [...prev, entry]);

      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
      popTimerRef.current = window.setTimeout(() => {
        popTimerRef.current = null;
        startNextRound(roundNumber + 1, config);
      }, 1500);
    } else {
      // Safe pump
      const nextPumps = pumps + 1;
      const nextWager = Number((currentWager + config.valuePerPump).toFixed(2));
      setPumps(nextPumps);
      setCurrentWager(nextWager);

      setIsShaking(false);
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
      // Re-trigger shake animation cleanly
      requestAnimationFrame(() => {
        setIsShaking(true);
        shakeTimerRef.current = window.setTimeout(() => {
          setIsShaking(false);
          shakeTimerRef.current = null;
        }, 280);
      });
    }
  }, [roundActive, sessionEnded, pumps, popLimit, roundNumber, currentWager, config, startNextRound]);

  const handleCollect = useCallback(() => {
    if (!roundActive || sessionEnded || pumps === 0) return;

    const bankedVal = currentWager;
    const nextEquity = Number((equity + bankedVal).toFixed(2));
    setEquity(nextEquity);
    setPersonalBest(saveBalloonPB(nextEquity));

    const entry: BalloonHistoryItem = {
      round: roundNumber,
      pumps,
      value: bankedVal,
      success: true,
    };
    setHistory((prev) => [...prev, entry]);

    startNextRound(roundNumber + 1, config);
  }, [roundActive, sessionEnded, pumps, currentWager, equity, roundNumber, config, startNextRound]);

  const handleEndSession = useCallback(() => {
    clearTimers();
    setRoundActive(false);
    setIsPopped(false);
    setPersonalBest(saveBalloonPB(equity));
    setSessionEnded(true);
  }, [clearTimers, equity]);

  // Keyboard shortcuts: Space to Pump, Enter to Bank
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (sessionEnded) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handlePump();
      } else if (e.code === 'Enter') {
        e.preventDefault();
        handleCollect();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sessionEnded, handlePump, handleCollect]);

  // Risk tier calculation (matches legacy blue -> purple -> red warning)
  const riskTier = useMemo(() => {
    if (pumps > config.maxVol * 0.75) {
      return {
        label: 'CRITICAL',
        tone: 'rose' as const,
        gradient: 'from-rose-400 via-rose-500 to-rose-700',
        glow: 'shadow-[0_12px_48px_rgba(244,63,94,0.38)]',
      };
    }
    if (pumps > config.maxVol * 0.5) {
      return {
        label: 'ELEVATED',
        tone: 'violet' as const,
        gradient: 'from-violet-400 via-purple-500 to-violet-700',
        glow: 'shadow-[0_12px_44px_rgba(139,92,246,0.34)]',
      };
    }
    return {
      label: 'NOMINAL',
      tone: 'sky' as const,
      gradient: 'from-sky-400 via-blue-500 to-blue-700',
      glow: 'shadow-[0_12px_40px_rgba(59,130,246,0.32)]',
    };
  }, [pumps, config.maxVol]);

  // Derived telemetry
  const chartData = useMemo(() => history.slice(-20).map((h) => ({ ...h, label: `R${h.round}` })), [history]);

  const stats = useMemo(() => {
    const banked = history.filter((h) => h.success);
    const popped = history.filter((h) => !h.success);
    const avgBankedPumps =
      banked.length > 0
        ? (banked.reduce((sum, item) => sum + item.pumps, 0) / banked.length).toFixed(1)
        : '0.0';
    const avgAllPumps =
      history.length > 0
        ? (history.reduce((sum, item) => sum + item.pumps, 0) / history.length).toFixed(1)
        : '0.0';
    return {
      bankedCount: banked.length,
      poppedCount: popped.length,
      avgBankedPumps,
      avgAllPumps,
    };
  }, [history]);

  const balloonSize = Math.min(268, 112 + pumps * 9);

  return (
    <GameShell
      title="Balloon Game"
      category="Risk vs Reward"
      backTo="/zap-n"
      accentTone="sky"
      maxWidthClass="max-w-6xl"
      hud={
        <div className="flex items-center gap-4 sm:gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Round
            </div>
            <div className="font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {config.maxRounds > 0 ? `${Math.min(roundNumber, config.maxRounds)} / ${config.maxRounds}` : `#${roundNumber}`}
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Session Equity
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--tone-emerald)] tabular-nums">
              ${equity.toFixed(2)}
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Best
            </div>
            <div className="font-mono text-sm font-bold text-[var(--tone-amber)] tabular-nums">
              ${personalBest.toFixed(2)}
            </div>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Shortcuts: [SPACE] Pump Balloon  •  [ENTER] Bank Profit
        </span>
      }
    >
      <style>{`
        @keyframes balloon-shake {
          0%, 100% { transform: translateX(0) rotate(0deg); }
          25% { transform: translateX(-5px) rotate(-4deg); }
          75% { transform: translateX(5px) rotate(4deg); }
        }
        @keyframes balloon-pop {
          0% { transform: scale(1); opacity: 1; }
          45% { transform: scale(1.42); opacity: 0.75; }
          100% { transform: scale(0); opacity: 0; }
        }
        .animate-balloon-shake {
          animation: balloon-shake 0.28s ease-in-out;
        }
        .animate-balloon-pop {
          animation: balloon-pop 0.24s ease-out forwards;
        }
      `}</style>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Sidebar: Configuration & Risk Appetite Chart */}
        <div className="lg:col-span-4 space-y-5">
          <Panel accent="sky">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[var(--tone-sky)]" />
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-primary)]">
                  Configuration
                </h2>
              </div>
              <Badge tone="sky">BART Protocol</Badge>
            </div>

            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  <span>Max Volatility (Pop Limit)</span>
                  <span className="text-[var(--tone-sky)] font-bold">Limit ~{draftMaxVol}</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={64}
                  step={8}
                  value={draftMaxVol}
                  onChange={(e) => setDraftMaxVol(Number(e.target.value))}
                  className="terminal-range w-full"
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                  Lower limit increases early pop probability.
                </p>
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  <span>Value per Pump</span>
                  <span className="text-[var(--tone-emerald)] font-bold">${draftValuePerPump.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.01}
                  max={0.25}
                  step={0.01}
                  value={draftValuePerPump}
                  onChange={(e) => setDraftValuePerPump(Number(e.target.value))}
                  className="terminal-range w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  <span>Session Rounds</span>
                  <span className="text-[var(--text-primary)] font-bold">
                    {draftMaxRounds === 0 ? 'Unlimited' : `${draftMaxRounds} Rounds`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[10, 20, 30, 0].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDraftMaxRounds(val)}
                      className={cn(
                        'min-h-[44px] py-2 rounded-xl text-xs font-mono font-semibold border transition-colors cursor-pointer',
                        draftMaxRounds === val
                          ? 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]'
                          : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      {val === 0 ? '∞' : val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] flex gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="flex-1 min-h-[44px]"
                  onClick={() => startNewSession()}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Apply &amp; Reset
                </Button>
                {!sessionEnded && history.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    onClick={handleEndSession}
                    title="End session and view summary"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Finish
                  </Button>
                )}
              </div>
            </div>
          </Panel>

          {/* Risk Appetite Telemetry Chart */}
          <Panel>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Risk Appetite (Last 20)
              </h3>
              <Badge tone="neutral">Avg {stats.avgAllPumps} P</Badge>
            </div>
            <div className="h-40 w-full">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
                    <YAxis
                      allowDecimals={false}
                      stroke="var(--text-muted)"
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--bg-surface-hover)' }}
                      content={<BalloonChartTooltip />}
                    />
                    <Bar dataKey="pumps" radius={[4, 4, 0, 0]}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.round}
                          fill={entry.success ? 'var(--tone-sky)' : 'var(--tone-rose)'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                  Complete a round to plot pump telemetry
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Right Stage: Interactive Balloon Lab */}
        <div className="lg:col-span-8 flex flex-col gap-5 order-first lg:order-none">
          <Panel className="flex-1 flex flex-col justify-between min-h-[460px] sm:min-h-[500px] relative overflow-hidden">
            {sessionEnded ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] text-[var(--tone-amber)] flex items-center justify-center mb-4">
                  <Trophy className="w-7 h-7" />
                </div>
                <Badge tone="emerald" className="mb-3">
                  Session Summary
                </Badge>
                <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[var(--text-primary)] tracking-tight mb-1">
                  Risk Calibration Complete
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mb-6">
                  {history.length} rounds completed • Pop Limit ~{config.maxVol} • $
                  {config.valuePerPump.toFixed(2)}/pump
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-2xl mb-7 text-left">
                  <MetricTile
                    label="Banked Equity"
                    value={`$${equity.toFixed(2)}`}
                    tone="emerald"
                  />
                  <MetricTile
                    label="Personal Best"
                    value={`$${personalBest.toFixed(2)}`}
                    tone="amber"
                  />
                  <MetricTile
                    label="Banked / Popped"
                    value={`${stats.bankedCount}/${stats.poppedCount}`}
                    tone="sky"
                  />
                  <MetricTile
                    label="Adj. Avg Pumps"
                    value={stats.avgBankedPumps}
                    sublabel="BANKED"
                    tone="violet"
                  />
                </div>

                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="min-h-[44px]"
                  onClick={() => startNewSession()}
                >
                  <RotateCcw className="w-4 h-4" />
                  Launch New Session
                </Button>
              </div>
            ) : (
              <>
                {/* Top Stage HUD */}
                <div className="flex items-start justify-between gap-2 sm:gap-4">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Current Balloon Cash
                    </div>
                    <div
                      className={cn(
                        'font-mono text-2xl sm:text-3xl font-black tracking-tight tabular-nums mt-0.5 transition-colors',
                        isPopped ? 'text-[var(--tone-rose)]' : 'text-[var(--text-primary)]'
                      )}
                    >
                      ${currentWager.toFixed(2)}
                    </div>
                  </div>

                  <div className="flex flex-col items-center">
                    <Badge tone={riskTier.tone}>
                      {riskTier.label === 'CRITICAL' && <AlertTriangle className="w-3 h-3" />}
                      Pressure: {riskTier.label}
                    </Badge>
                  </div>

                  <div className="text-right">
                    <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Exposure
                    </div>
                    <div className="font-mono text-2xl sm:text-3xl font-black text-[var(--tone-sky)] tabular-nums mt-0.5">
                      {pumps} <span className="text-xs font-semibold text-[var(--text-muted)]">PUMPS</span>
                    </div>
                  </div>
                </div>

                {/* Balloon Canvas */}
                <div className="flex-1 flex flex-col items-center justify-center relative py-4 sm:py-6 min-h-[260px] sm:min-h-[300px]">
                  {isPopped && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center z-20 pointer-events-none px-4 text-center">
                      <span className="text-5xl sm:text-6xl font-black text-[var(--tone-rose)] tracking-tighter uppercase drop-shadow-sm">
                        POPPED!
                      </span>
                      <span className="mt-2 font-mono text-xs font-semibold text-[var(--tone-rose)] bg-[var(--bg-elevated)] border border-[var(--tone-rose-border)] px-3 py-1 rounded-full uppercase tracking-widest">
                        Lost ${currentWager.toFixed(2)} at {pumps} pumps
                      </span>
                    </div>
                  )}

                  <div className="relative flex flex-col items-center justify-center">
                    <div
                      style={{
                        width: `min(${balloonSize}px, 66vw)`,
                        height: `min(${balloonSize}px, 66vw)`,
                        transition:
                          'width 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), height 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                      }}
                      className={cn(
                        'rounded-full bg-gradient-to-br relative z-10 flex items-center justify-center select-none',
                        riskTier.gradient,
                        riskTier.glow,
                        isShaking && 'animate-balloon-shake',
                        isPopped && 'animate-balloon-pop'
                      )}
                    >
                      {/* Specular highlight */}
                      <div className="w-3/5 h-3/5 rounded-full bg-gradient-to-br from-white/30 to-transparent absolute top-3 left-3 pointer-events-none" />
                      <span className="font-mono text-sm sm:text-base font-extrabold text-white/95 drop-shadow tabular-nums">
                        ${currentWager.toFixed(2)}
                      </span>
                    </div>

                    {/* Knot & Pump Valve */}
                    <div
                      className={cn(
                        'w-4 h-3 bg-[var(--text-muted)] rounded-b-md -mt-1 z-0 transition-opacity',
                        isPopped && 'opacity-0'
                      )}
                    />
                    <div className="w-1 h-12 sm:h-14 bg-[var(--border-strong)] z-0" />
                    <div className="w-16 h-2 rounded-full bg-[var(--bg-inset)] border border-[var(--border-strong)]" />
                  </div>
                </div>

                {/* Action Controls */}
                <div className="w-full max-w-lg mx-auto grid grid-cols-2 gap-3 sm:gap-4 pt-2">
                  <button
                    type="button"
                    disabled={!roundActive}
                    onClick={handlePump}
                    className={cn(
                      'min-h-[60px] rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] border border-sky-400/40 py-3.5 sm:py-4 px-4 sm:px-5 text-white transition-all shadow-sm flex flex-col items-center justify-center gap-1 cursor-pointer',
                      !roundActive && 'opacity-45 cursor-not-allowed'
                    )}
                  >
                    <span className="inline-flex items-center gap-2 text-base sm:text-lg font-extrabold tracking-wide">
                      <Flame className="w-5 h-5" />
                      PUMP
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-widest text-white/85">
                      +${config.valuePerPump.toFixed(2)}
                      <span className="hidden sm:inline"> • [Space]</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!roundActive || pumps === 0}
                    onClick={handleCollect}
                    className={cn(
                      'min-h-[60px] rounded-xl active:scale-[0.98] border py-3.5 sm:py-4 px-4 sm:px-5 transition-all flex flex-col items-center justify-center gap-1',
                      roundActive && pumps > 0
                        ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white shadow-sm cursor-pointer'
                        : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-60 cursor-not-allowed'
                    )}
                  >
                    <span className="inline-flex items-center gap-2 text-base sm:text-lg font-extrabold tracking-wide">
                      <PiggyBank className="w-5 h-5" />
                      BANK
                    </span>
                    <span
                      className={cn(
                        'font-mono text-[10px] uppercase tracking-widest',
                        roundActive && pumps > 0 ? 'text-white/85' : 'text-[var(--text-muted)]'
                      )}
                    >
                      Secure Profit
                      <span className="hidden sm:inline"> • [Enter]</span>
                    </span>
                  </button>
                </div>
              </>
            )}
          </Panel>

          {/* Trade History Strip */}
          <Panel padded={false} className="p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Trade History ({history.length})
              </span>
              <div className="flex items-center gap-3 text-[11px] font-mono">
                <span className="text-[var(--tone-emerald)] font-medium">{stats.bankedCount} Banked</span>
                <span className="text-[var(--border-strong)]">|</span>
                <span className="text-[var(--tone-rose)] font-medium">{stats.poppedCount} Popped</span>
              </div>
            </div>

            {history.length === 0 ? (
              <div className="py-3 text-center text-xs font-mono text-[var(--text-muted)]">
                No completed balloons yet — press Pump to begin.
              </div>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {[...history].reverse().map((item) => (
                  <div
                    key={item.round}
                    className={cn(
                      'flex-shrink-0 w-18 rounded-xl px-2 py-2 border flex flex-col items-center justify-center font-mono',
                      item.success
                        ? 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)]'
                        : 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
                    )}
                  >
                    <span
                      className={cn(
                        'text-xs font-bold tabular-nums',
                        item.success ? 'text-[var(--tone-emerald)]' : 'text-[var(--tone-rose)]'
                      )}
                    >
                      {item.success ? `$${item.value.toFixed(2)}` : 'POP'}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      R{item.round} • {item.pumps}P
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </GameShell>
  );
}
