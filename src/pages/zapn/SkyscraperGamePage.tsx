import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  RotateCcw,
  RefreshCw,
  Trophy,
  ArrowRight,
  Flag,
  Sparkles,
  Layers,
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

const BLOCK_COLORS = [
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Yellow
  '#22c55e', // Green
  '#3b82f6', // Blue
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#14b8a6', // Teal
  '#06b6d4', // Cyan
  '#6366f1', // Indigo
];

type Stacks = [number[], number[], number[]];

interface EfficiencyPoint {
  move: number;
  eff: number;
}

interface EfficiencyTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: EfficiencyPoint }>;
}

function EfficiencyTooltip({ active, payload }: EfficiencyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-[11px] font-mono shadow-lg">
      <div className="text-[var(--text-muted)] mb-0.5">Move {pt.move}</div>
      <div className="text-[var(--text-primary)]">
        Efficiency: <span className="font-bold text-[var(--tone-violet)]">{pt.eff}%</span>
      </div>
    </div>
  );
}

interface CompletedLevel {
  level: number;
  blocks: number;
  moves: number;
  optimal: number | null;
  efficiency: number | null;
  seconds: number;
}

function cloneStacks(s: Stacks): Stacks {
  return [[...s[0]], [...s[1]], [...s[2]]];
}

function stacksEqual(a: Stacks, b: Stacks): boolean {
  for (let i = 0; i < 3; i++) {
    if (a[i].length !== b[i].length) return false;
    for (let j = 0; j < a[i].length; j++) {
      if (a[i][j] !== b[i][j]) return false;
    }
  }
  return true;
}

function serializeStacks(s: Stacks): string {
  return `${s[0].join(',')}|${s[1].join(',')}|${s[2].join(',')}`;
}

function generateRandomDistribution(numBlocks: number): Stacks {
  const blocks = Array.from({ length: numBlocks }, (_, i) => i);
  // Fisher-Yates shuffle
  for (let i = blocks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  }
  const dist: Stacks = [[], [], []];
  for (const b of blocks) {
    const randPeg = Math.floor(Math.random() * 3);
    dist[randPeg].push(b);
  }
  return dist;
}

function solveBFS(start: Stacks, goal: Stacks): number | null {
  const startStr = serializeStacks(start);
  const goalStr = serializeStacks(goal);
  if (startStr === goalStr) return 0;

  const queue: Array<[Stacks, number]> = [[cloneStacks(start), 0]];
  const visited = new Set<string>([startStr]);
  let head = 0;
  const MAX_ITER = 30000;

  while (head < queue.length && head < MAX_ITER) {
    const [current, dist] = queue[head++];

    for (let from = 0; from < 3; from++) {
      if (current[from].length === 0) continue;
      for (let to = 0; to < 3; to++) {
        if (from === to) continue;
        const next = cloneStacks(current);
        const block = next[from].pop()!;
        next[to].push(block);
        const nextStr = serializeStacks(next);
        if (nextStr === goalStr) {
          return dist + 1;
        }
        if (!visited.has(nextStr)) {
          visited.add(nextStr);
          queue.push([next, dist + 1]);
        }
      }
    }
  }
  return null;
}

function createPuzzle(numBlocks: number): {
  initial: Stacks;
  target: Stacks;
  optimal: number | null;
} {
  const target = generateRandomDistribution(numBlocks);
  let initial = generateRandomDistribution(numBlocks);
  let guard = 0;
  while (stacksEqual(initial, target) && guard < 20) {
    initial = generateRandomDistribution(numBlocks);
    guard++;
  }
  const optimal = numBlocks <= 6 ? solveBFS(initial, target) : null;
  return { initial, target, optimal };
}

function formatTimer(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function loadSkyscraperPB(): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const val = map.skyscraper;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function saveSkyscraperPB(solved: number): number {
  const map = readLocalJSON<Record<string, unknown>>(ZAPN_PB_KEY, {});
  const prev =
    typeof map.skyscraper === 'number' && Number.isFinite(map.skyscraper) ? map.skyscraper : 0;
  if (solved > prev) {
    writeLocalJSON(ZAPN_PB_KEY, { ...map, skyscraper: solved });
    return solved;
  }
  return prev;
}

export function SkyscraperGamePage() {
  const [draftBlocks, setDraftBlocks] = useState(4);
  const [autoEscalate, setAutoEscalate] = useState(false);

  // Puzzle state
  const [numBlocks, setNumBlocks] = useState(4);
  const [level, setLevel] = useState(1);
  const [initialStacks, setInitialStacks] = useState<Stacks>([[], [], []]);
  const [stacks, setStacks] = useState<Stacks>([[], [], []]);
  const [target, setTarget] = useState<Stacks>([[], [], []]);
  const [minMoves, setMinMoves] = useState<number | null>(null);
  const [selectedPeg, setSelectedPeg] = useState<number>(-1);
  const [moves, setMoves] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [effSeries, setEffSeries] = useState<EfficiencyPoint[]>([{ move: 0, eff: 100 }]);
  const [levelSolved, setLevelSolved] = useState(false);
  const [showWinModal, setShowWinModal] = useState(false);

  // Session state
  const [completedLevels, setCompletedLevels] = useState<CompletedLevel[]>([]);
  const [personalBest, setPersonalBest] = useState<number>(() => loadSkyscraperPB());
  const [sessionEnded, setSessionEnded] = useState(false);

  const timerRef = useRef<number | null>(null);
  const modalDelayRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (modalDelayRef.current !== null) {
      window.clearTimeout(modalDelayRef.current);
      modalDelayRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }
    const startedAt = Date.now();
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
  }, []);

  const launchLevel = useCallback(
    (blocksCount: number, nextLevelNum: number) => {
      clearTimers();
      const puzzle = createPuzzle(blocksCount);
      setNumBlocks(blocksCount);
      setLevel(nextLevelNum);
      setInitialStacks(cloneStacks(puzzle.initial));
      setStacks(cloneStacks(puzzle.initial));
      setTarget(cloneStacks(puzzle.target));
      setMinMoves(puzzle.optimal);
      setSelectedPeg(-1);
      setMoves(0);
      setEffSeries([{ move: 0, eff: 100 }]);
      setLevelSolved(false);
      setShowWinModal(false);
      startTimer();
    },
    [clearTimers, startTimer]
  );

  // Initialize first puzzle on mount
  useEffect(() => {
    launchLevel(4, 1);
    return clearTimers;
  }, [launchLevel, clearTimers]);

  const startNewSession = useCallback(() => {
    setCompletedLevels([]);
    setSessionEnded(false);
    launchLevel(draftBlocks, 1);
  }, [draftBlocks, launchLevel]);

  const resetCurrentLevel = useCallback(() => {
    if (sessionEnded) return;
    if (modalDelayRef.current !== null) {
      window.clearTimeout(modalDelayRef.current);
      modalDelayRef.current = null;
    }
    setStacks(cloneStacks(initialStacks));
    setSelectedPeg(-1);
    setMoves(0);
    setEffSeries([{ move: 0, eff: 100 }]);
    setLevelSolved(false);
    setShowWinModal(false);
    startTimer();
  }, [initialStacks, sessionEnded, startTimer]);

  const calcOptimal = numBlocks <= 6 && minMoves !== null && minMoves > 0;

  const currentEfficiency = useMemo(() => {
    if (!calcOptimal || minMoves === null) return null;
    if (moves <= minMoves) return 100;
    return Math.round((minMoves / moves) * 100);
  }, [calcOptimal, minMoves, moves]);

  const handlePegClick = useCallback(
    (pegIndex: number) => {
      if (levelSolved || sessionEnded) return;

      if (selectedPeg === -1) {
        if (stacks[pegIndex].length > 0) {
          setSelectedPeg(pegIndex);
        }
        return;
      }

      if (selectedPeg === pegIndex) {
        setSelectedPeg(-1);
        return;
      }

      // Move top block from selectedPeg -> pegIndex
      const next = cloneStacks(stacks);
      const block = next[selectedPeg].pop();
      if (block === undefined) {
        setSelectedPeg(-1);
        return;
      }
      next[pegIndex].push(block);

      const nextMoves = moves + 1;
      setStacks(next);
      setSelectedPeg(-1);
      setMoves(nextMoves);

      if (numBlocks <= 6 && minMoves !== null && minMoves > 0) {
        const nextEff = nextMoves <= minMoves ? 100 : Math.round((minMoves / nextMoves) * 100);
        setEffSeries((prev) => [...prev, { move: nextMoves, eff: nextEff }]);
      }

      // Check win
      if (stacksEqual(next, target)) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setLevelSolved(true);

        const finalEff =
          numBlocks <= 6 && minMoves !== null && minMoves > 0
            ? nextMoves <= minMoves
              ? 100
              : Math.round((minMoves / nextMoves) * 100)
            : null;

        const record: CompletedLevel = {
          level,
          blocks: numBlocks,
          moves: nextMoves,
          optimal: minMoves,
          efficiency: finalEff,
          seconds: elapsedSec,
        };

        setCompletedLevels((prev) => {
          const updated = [...prev, record];
          setPersonalBest(saveSkyscraperPB(updated.length));
          return updated;
        });

        modalDelayRef.current = window.setTimeout(() => {
          modalDelayRef.current = null;
          setShowWinModal(true);
        }, 320);
      }
    },
    [levelSolved, sessionEnded, selectedPeg, stacks, moves, numBlocks, minMoves, target, level, elapsedSec]
  );

  const handleNextLevel = useCallback(() => {
    const nextBlocks = autoEscalate ? Math.min(10, numBlocks + 1) : draftBlocks;
    if (autoEscalate) {
      setDraftBlocks(nextBlocks);
    }
    launchLevel(nextBlocks, level + 1);
  }, [autoEscalate, numBlocks, draftBlocks, launchLevel, level]);

  const handleFinishSession = useCallback(() => {
    clearTimers();
    setShowWinModal(false);
    setSessionEnded(true);
  }, [clearTimers]);

  // Keyboard shortcuts: 1/2/3 select/move pegs, R reset level, Escape deselect
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (sessionEnded) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;

      if (showWinModal) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleNextLevel();
        }
        return;
      }

      if (e.key === '1') handlePegClick(0);
      else if (e.key === '2') handlePegClick(1);
      else if (e.key === '3') handlePegClick(2);
      else if (e.key === 'Escape') setSelectedPeg(-1);
      else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetCurrentLevel();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sessionEnded, showWinModal, handlePegClick, handleNextLevel, resetCurrentLevel]);

  const effColor = useMemo(() => {
    if (currentEfficiency === null) {
      return {
        stroke: 'var(--text-muted)',
        fill: 'var(--bg-inset)',
        text: 'text-[var(--text-muted)]',
      };
    }
    if (currentEfficiency === 100) {
      return {
        stroke: 'var(--tone-emerald)',
        fill: 'var(--tone-emerald-soft)',
        text: 'text-[var(--tone-emerald)]',
      };
    }
    if (currentEfficiency >= 70) {
      return {
        stroke: 'var(--tone-amber)',
        fill: 'var(--tone-amber-soft)',
        text: 'text-[var(--tone-amber)]',
      };
    }
    return {
      stroke: 'var(--tone-rose)',
      fill: 'var(--tone-rose-soft)',
      text: 'text-[var(--tone-rose)]',
    };
  }, [currentEfficiency]);

  const sessionStats = useMemo(() => {
    const rated = completedLevels.filter((l) => l.efficiency !== null);
    const avgEff =
      rated.length > 0
        ? Math.round(rated.reduce((sum, l) => sum + (l.efficiency ?? 0), 0) / rated.length)
        : null;
    const perfectCount = rated.filter((l) => l.efficiency === 100).length;
    const totalSeconds = completedLevels.reduce((sum, l) => sum + l.seconds, 0);
    return { avgEff, perfectCount, totalSeconds };
  }, [completedLevels]);

  const latestSolved = completedLevels[completedLevels.length - 1] ?? null;

  return (
    <GameShell
      title="Skyscraper"
      category="Logic & Planning"
      backTo="/zap-n"
      accentTone="violet"
      maxWidthClass="max-w-6xl"
      hud={
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Level
            </div>
            <div className="font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
              #{level}{' '}
              <span className="text-[var(--text-muted)] font-normal">
                ({completedLevels.length} solved)
              </span>
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Time
            </div>
            <div className="font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {formatTimer(elapsedSec)}
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--tone-violet)]">
              Efficiency
            </div>
            <div className={cn('font-mono text-sm font-extrabold tabular-nums', effColor.text)}>
              {currentEfficiency !== null ? `${currentEfficiency}%` : 'N/A'}
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--border-subtle)]" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Moves / Opt
            </div>
            <div className="font-mono text-base font-extrabold text-[var(--text-primary)] tabular-nums">
              {moves}
              <span className="text-[var(--text-muted)] mx-1">/</span>
              <span className="text-[var(--tone-violet)]">{calcOptimal ? minMoves : '—'}</span>
            </div>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Controls: Click pegs or press [1] [2] [3] to move • [R] Reset Level • [ESC] Deselect
        </span>
      }
    >
      {sessionEnded ? (
        <Panel accent="violet" className="py-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] text-[var(--tone-violet)] flex items-center justify-center mx-auto mb-4">
            <Trophy className="w-7 h-7" />
          </div>
          <Badge tone="violet" className="mb-3">
            Session Summary
          </Badge>
          <h2 className="font-editorial text-2xl font-semibold text-[var(--text-primary)] tracking-tight mb-1">
            Planning Drill Complete
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mb-7">
            Spatial planning &amp; lookahead efficiency telemetry
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto mb-7 text-left">
            <MetricTile
              label="Puzzles Solved"
              value={completedLevels.length}
              tone="violet"
            />
            <MetricTile
              label="Personal Best"
              value={personalBest}
              sublabel="SOLVED"
              tone="amber"
            />
            <MetricTile
              label="Avg Efficiency"
              value={sessionStats.avgEff !== null ? `${sessionStats.avgEff}%` : 'N/A'}
              tone="emerald"
            />
            <MetricTile
              label="Perfect Solves"
              value={sessionStats.perfectCount}
              sublabel={`of ${completedLevels.length}`}
              tone="sky"
            />
          </div>

          {completedLevels.length > 0 && (
            <div className="max-w-2xl mx-auto mb-7 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] overflow-hidden text-left">
              <div className="hidden sm:grid sm:grid-cols-5 px-4 py-2.5 border-b border-[var(--border-subtle)] text-[10px] font-mono uppercase tracking-widest text-[var(--text-muted)]">
                <span>Level</span>
                <span>Blocks</span>
                <span>Moves / Opt</span>
                <span>Efficiency</span>
                <span className="text-right">Time</span>
              </div>
              <div className="divide-y divide-[var(--border-subtle)] max-h-64 overflow-y-auto">
                {completedLevels.map((row) => (
                  <div
                    key={row.level}
                    className="grid grid-cols-2 sm:grid-cols-5 gap-y-1 gap-x-3 px-4 py-3 sm:py-2 text-xs font-mono text-[var(--text-secondary)] tabular-nums"
                  >
                    <span className="text-[var(--text-primary)] font-semibold">
                      <span className="sm:hidden text-[var(--text-muted)] font-normal mr-1">
                        Lvl
                      </span>
                      #{row.level}
                    </span>
                    <span className="text-right sm:text-left">{row.blocks} blk</span>
                    <span>
                      <span className="sm:hidden text-[var(--text-muted)] mr-1">Moves:</span>
                      {row.moves} / {row.optimal ?? '—'}
                    </span>
                    <span
                      className={cn(
                        'text-right sm:text-left',
                        row.efficiency === 100
                          ? 'text-[var(--tone-emerald)] font-bold'
                          : row.efficiency !== null && row.efficiency >= 70
                            ? 'text-[var(--tone-amber)]'
                            : 'text-[var(--text-muted)]'
                      )}
                    >
                      {row.efficiency !== null ? `${row.efficiency}%` : 'N/A'}
                    </span>
                    <span className="col-span-2 sm:col-span-1 sm:text-right text-[var(--text-muted)]">
                      <span className="sm:hidden mr-1">Time:</span>
                      {formatTimer(row.seconds)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Button
            type="button"
            variant="primary"
            size="lg"
            className="min-h-[44px]"
            onClick={startNewSession}
          >
            <RotateCcw className="w-4 h-4" />
            Start New Session
          </Button>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Column (desktop) / Bottom (mobile): Settings & Live Efficiency */}
          <div className="order-3 lg:order-1 lg:col-span-3 space-y-5">
            <Panel accent="violet">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--tone-violet)]" />
                  <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-primary)]">
                    Settings
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-[var(--tone-amber)] font-semibold">
                  PB: {personalBest}
                </span>
              </div>

              <div className="space-y-5">
                <div>
                  <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                    <span>Blocks</span>
                    <span className="text-[var(--tone-violet)] font-bold">{draftBlocks} Blocks</span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={10}
                    step={1}
                    value={draftBlocks}
                    onChange={(e) => setDraftBlocks(Number(e.target.value))}
                    className="terminal-range w-full"
                  />
                  <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                    {draftBlocks <= 6
                      ? 'Exact BFS optimal par enabled.'
                      : '7+ blocks: complexity disables BFS solver.'}
                  </p>
                </div>

                <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3 py-2.5 cursor-pointer">
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                      Auto-Step Level
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">+1 block each solve</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoEscalate}
                    onChange={(e) => setAutoEscalate(e.target.checked)}
                    className="accent-[var(--accent)] w-4 h-4 cursor-pointer"
                  />
                </label>

                <div className="space-y-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    className="w-full min-h-[44px]"
                    onClick={() => launchLevel(draftBlocks, level)}
                  >
                    <Layers className="w-4 h-4" />
                    New Puzzle
                  </Button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      className="min-h-[44px] px-3"
                      onClick={resetCurrentLevel}
                      disabled={moves === 0 && !levelSolved}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      className="min-h-[44px] px-3"
                      onClick={handleFinishSession}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Summary
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>

            {/* Live Efficiency Curve */}
            <Panel>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  Live Efficiency
                </h3>
                <span className={cn('font-mono text-lg font-black tabular-nums', effColor.text)}>
                  {currentEfficiency !== null ? `${currentEfficiency}%` : 'N/A'}
                </span>
              </div>
              <div className="h-32 w-full">
                {calcOptimal ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={effSeries} margin={{ top: 6, right: 4, left: -28, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                      <YAxis domain={[0, 105]} hide />
                      <Tooltip content={<EfficiencyTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="eff"
                        stroke={effColor.stroke}
                        fill={effColor.fill}
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-center text-[11px] font-mono text-[var(--text-muted)] px-2">
                    Optimal par disabled for {numBlocks} blocks
                  </div>
                )}
              </div>
            </Panel>
          </div>

          {/* Center Column (desktop) / Second (mobile, right below Target Blueprint): Interactive Workspace */}
          <div className="order-2 lg:order-2 lg:col-span-6 flex flex-col">
            <Panel
              className={cn(
                'flex-1 flex flex-col justify-between min-h-[360px] sm:min-h-[460px] transition-all duration-300 relative',
                levelSolved &&
                  'border-[var(--tone-emerald-border)] shadow-[0_0_32px_var(--tone-emerald-soft)]'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                  Your Workspace
                </span>
                <Badge tone={selectedPeg !== -1 ? 'violet' : levelSolved ? 'emerald' : 'neutral'}>
                  {levelSolved
                    ? 'Target Matched'
                    : selectedPeg !== -1
                      ? `Peg ${selectedPeg + 1} Selected — Pick Destination`
                      : 'Select a Peg to Lift Block'}
                </Badge>
              </div>

              <div className="flex-1 flex items-end justify-center gap-2.5 sm:gap-7 pt-6 pb-10">
                {stacks.map((peg, pegIdx) => {
                  const isSelected = selectedPeg === pegIdx;
                  const canDrop = selectedPeg !== -1 && selectedPeg !== pegIdx;
                  return (
                    <button
                      key={pegIdx}
                      type="button"
                      onClick={() => handlePegClick(pegIdx)}
                      className={cn(
                        'relative flex-1 max-w-[7rem] sm:w-28 min-h-[13.5rem] sm:min-h-[16.5rem] rounded-t-xl border border-b-4 pb-2 pt-6 px-1.5 sm:px-2 flex flex-col-reverse items-center transition-all cursor-pointer touch-manipulation select-none group focus:outline-none',
                        isSelected
                          ? 'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] border-b-[var(--tone-violet)] ring-1 ring-[var(--tone-violet-border)]'
                          : canDrop
                            ? 'bg-[var(--bg-surface-hover)] border-[var(--border-strong)] border-b-[var(--border-strong)] hover:bg-[var(--tone-violet-soft)] hover:border-b-[var(--tone-violet)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] border-b-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] hover:border-b-[var(--tone-violet)]'
                      )}
                    >
                      {/* Peg center rod */}
                      <div className="pointer-events-none absolute bottom-1 top-6 w-1.5 rounded-full bg-[var(--border-strong)] z-0" />

                      {/* Blocks */}
                      {peg.map((colorIdx, blockPos) => {
                        const isTopSelected = isSelected && blockPos === peg.length - 1;
                        return (
                          <div
                            key={`${pegIdx}-${blockPos}-${colorIdx}`}
                            style={{ backgroundColor: BLOCK_COLORS[colorIdx] ?? '#3b82f6' }}
                            className={cn(
                              'relative z-10 w-4/5 h-5 rounded-md mb-1 border border-black/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-150',
                              isTopSelected &&
                                '-translate-y-3 ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--bg-inset)] shadow-lg'
                            )}
                          />
                        );
                      })}

                      {/* Peg index label */}
                      <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 font-mono text-[10px] uppercase tracking-widest text-[var(--text-muted)] group-hover:text-[var(--text-primary)] whitespace-nowrap">
                        Peg {pegIdx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 text-center text-[11px] font-mono text-[var(--text-muted)]">
                Select any non-empty peg to lift its top block, then select a destination peg.
              </div>
            </Panel>
          </div>

          {/* Right Column (desktop) / First (mobile, right above Workspace): Target Goal */}
          <div className="order-1 lg:order-3 lg:col-span-3 flex flex-col">
            <Panel
              accent="violet"
              className="flex-1 flex flex-col justify-between min-h-0 lg:min-h-[340px]"
            >
              <div className="text-center">
                <Badge tone="violet">Target Blueprint</Badge>
                <p className="text-[11px] text-[var(--text-muted)] mt-2">
                  Match exact peg order &amp; vertical stack
                </p>
              </div>

              <div className="flex-1 flex items-end justify-center gap-3 pt-4 pb-8 lg:py-8">
                {target.map((peg, pegIdx) => (
                  <div
                    key={pegIdx}
                    className="relative w-14 min-h-[7.5rem] sm:min-h-[9rem] lg:min-h-[14rem] border-b-2 border-[var(--border-strong)] pb-1.5 flex flex-col-reverse items-center"
                  >
                    <div className="pointer-events-none absolute bottom-1 top-3 w-1 rounded-full bg-[var(--border-strong)] z-0" />
                    {peg.map((colorIdx, blockPos) => (
                      <div
                        key={`t-${pegIdx}-${blockPos}-${colorIdx}`}
                        style={{ backgroundColor: BLOCK_COLORS[colorIdx] ?? '#3b82f6' }}
                        className="relative z-10 w-4/5 h-3.5 lg:h-4 rounded-sm mb-1 border border-black/20 shadow-sm"
                      />
                    ))}
                    <span className="absolute -bottom-5 lg:-bottom-6 font-mono text-[10px] text-[var(--text-muted)]">
                      P{pegIdx + 1}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3 flex items-center justify-between text-xs font-mono">
                <span className="text-[var(--text-muted)]">Optimal Par</span>
                <span className="text-[var(--tone-violet)] font-bold">
                  {calcOptimal ? `${minMoves} moves` : 'Unbounded'}
                </span>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* Level Complete Modal */}
      {showWinModal && latestSolved && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-2xl glass-modal border-[var(--tone-violet-border)] overflow-hidden">
            <div className="h-1.5 w-full bg-gradient-to-r from-[var(--tone-violet)] via-[var(--tone-sky)] to-[var(--tone-emerald)]" />
            <div className="p-6 sm:p-7 text-center">
              <div className="w-12 h-12 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] text-[var(--tone-emerald)] flex items-center justify-center mx-auto mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--text-primary)] tracking-tight mb-1">
                Target Matched — Level #{latestSolved.level}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mb-5">
                {latestSolved.blocks} blocks reconstructed
              </p>

              <div className="grid grid-cols-3 gap-2.5 mb-5 text-left">
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    Time
                  </div>
                  <div className="font-mono text-base font-bold text-[var(--text-primary)] mt-0.5">
                    {formatTimer(latestSolved.seconds)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    Moves
                  </div>
                  <div className="font-mono text-base font-bold text-[var(--text-primary)] mt-0.5">
                    {latestSolved.moves}
                    {latestSolved.optimal !== null && (
                      <span className="text-xs text-[var(--text-muted)]">
                        /{latestSolved.optimal}
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    Efficiency
                  </div>
                  <div
                    className={cn(
                      'font-mono text-base font-bold mt-0.5',
                      latestSolved.efficiency === 100
                        ? 'text-[var(--tone-emerald)]'
                        : 'text-[var(--tone-amber)]'
                    )}
                  >
                    {latestSolved.efficiency !== null ? `${latestSolved.efficiency}%` : 'N/A'}
                  </div>
                </div>
              </div>

              <div className="mb-6">
                {latestSolved.optimal !== null ? (
                  latestSolved.moves <= latestSolved.optimal ? (
                    <Badge tone="emerald">Perfect Efficiency — Optimal Solution</Badge>
                  ) : (
                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                      +{latestSolved.moves - latestSolved.optimal} moves over optimal (
                      {latestSolved.optimal})
                    </span>
                  )
                ) : (
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    Optimal solver bypassed for &gt;6 blocks
                  </span>
                )}
              </div>

              <div className="flex gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="flex-1 min-h-[44px]"
                  onClick={handleFinishSession}
                >
                  End Summary
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="flex-1 min-h-[44px]"
                  onClick={handleNextLevel}
                >
                  Next Level
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </GameShell>
  );
}
