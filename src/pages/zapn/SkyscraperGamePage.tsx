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
      return { stroke: '#64748b', fill: 'rgba(100,116,139,0.12)', text: 'text-slate-500' };
    }
    if (currentEfficiency === 100) {
      return { stroke: '#10b981', fill: 'rgba(16,185,129,0.14)', text: 'text-emerald-400' };
    }
    if (currentEfficiency >= 70) {
      return { stroke: '#f59e0b', fill: 'rgba(245,158,11,0.14)', text: 'text-amber-400' };
    }
    return { stroke: '#f43f5e', fill: 'rgba(244,63,94,0.14)', text: 'text-rose-400' };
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
        <div className="flex items-center gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
              Level
            </div>
            <div className="font-mono text-sm font-bold text-slate-200 tabular-nums">
              #{level} <span className="text-slate-500">({completedLevels.length} solved)</span>
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
              Time
            </div>
            <div className="font-mono text-sm font-bold text-slate-100 tabular-nums">
              {formatTimer(elapsedSec)}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800 hidden sm:block" />
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-violet-400">
              Efficiency
            </div>
            <div className={cn('font-mono text-sm font-extrabold tabular-nums', effColor.text)}>
              {currentEfficiency !== null ? `${currentEfficiency}%` : 'N/A'}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
              Moves / Opt
            </div>
            <div className="font-mono text-base font-extrabold text-slate-100 tabular-nums">
              {moves}
              <span className="text-slate-600 mx-1">/</span>
              <span className="text-violet-400">{calcOptimal ? minMoves : '—'}</span>
            </div>
          </div>
        </div>
      }
      footerHint="Controls: Click pegs or press [1] [2] [3] to move  •  [R] Reset Level  •  [ESC] Deselect"
    >
      {sessionEnded ? (
        <Panel accent="violet" className="py-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center mx-auto mb-4">
            <Trophy className="w-7 h-7" />
          </div>
          <Badge tone="violet" className="mb-3">
            Session Summary
          </Badge>
          <h2 className="text-2xl font-extrabold text-slate-50 tracking-tight mb-1">
            Planning Drill Complete
          </h2>
          <p className="text-xs text-slate-400 mb-7">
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
            <div className="max-w-2xl mx-auto mb-7 rounded-xl bg-[#06090f] border border-slate-800/90 overflow-hidden text-left">
              <div className="grid grid-cols-5 px-4 py-2.5 border-b border-slate-800 text-[10px] font-mono uppercase tracking-widest text-slate-500">
                <span>Level</span>
                <span>Blocks</span>
                <span>Moves / Opt</span>
                <span>Efficiency</span>
                <span className="text-right">Time</span>
              </div>
              <div className="divide-y divide-slate-800/60 max-h-56 overflow-y-auto">
                {completedLevels.map((row) => (
                  <div
                    key={row.level}
                    className="grid grid-cols-5 px-4 py-2 text-xs font-mono text-slate-300 tabular-nums"
                  >
                    <span className="text-slate-400">#{row.level}</span>
                    <span>{row.blocks} blk</span>
                    <span>
                      {row.moves} / {row.optimal ?? '—'}
                    </span>
                    <span
                      className={cn(
                        row.efficiency === 100
                          ? 'text-emerald-400 font-bold'
                          : row.efficiency !== null && row.efficiency >= 70
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      )}
                    >
                      {row.efficiency !== null ? `${row.efficiency}%` : 'N/A'}
                    </span>
                    <span className="text-right text-slate-400">{formatTimer(row.seconds)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Button type="button" variant="primary" size="lg" onClick={startNewSession}>
            <RotateCcw className="w-4 h-4" />
            Start New Session
          </Button>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Column: Settings & Live Efficiency */}
          <div className="lg:col-span-3 space-y-5">
            <Panel accent="violet">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-violet-400" />
                  <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
                    Settings
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-amber-400">PB: {personalBest}</span>
              </div>

              <div className="space-y-5">
                <div>
                  <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-2">
                    <span>Blocks</span>
                    <span className="text-violet-400 font-bold">{draftBlocks} Blocks</span>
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
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    {draftBlocks <= 6
                      ? 'Exact BFS optimal par enabled.'
                      : '7+ blocks: complexity disables BFS solver.'}
                  </p>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-lg bg-[#06090f] border border-slate-800 px-3 py-2.5 cursor-pointer">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-200">Auto-Step Level</div>
                    <div className="text-[10px] text-slate-500">+1 block each solve</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoEscalate}
                    onChange={(e) => setAutoEscalate(e.target.checked)}
                    className="accent-violet-500 w-4 h-4 cursor-pointer"
                  />
                </label>

                <div className="space-y-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    className="w-full bg-violet-600 hover:bg-violet-500 border-violet-500/50"
                    onClick={() => launchLevel(draftBlocks, level)}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    New Puzzle
                  </Button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={resetCurrentLevel}
                      disabled={moves === 0 && !levelSolved}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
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
                <h3 className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-500">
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
                      <YAxis domain={[0, 105]} hide />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0c121e',
                          border: '1px solid #1e293b',
                          borderRadius: '8px',
                          fontSize: '11px',
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                        formatter={(val: number) => [`${val}%`, 'Efficiency']}
                        labelFormatter={(label) => `Move ${label}`}
                      />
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
                  <div className="h-full flex items-center justify-center text-center text-[11px] font-mono text-slate-600 px-2">
                    Optimal par disabled for {numBlocks} blocks
                  </div>
                )}
              </div>
            </Panel>
          </div>

          {/* Center Column: Interactive Workspace */}
          <div className="lg:col-span-6 flex flex-col">
            <Panel
              className={cn(
                'flex-1 flex flex-col justify-between min-h-[460px] transition-all duration-300 relative',
                levelSolved && 'border-emerald-500/70 shadow-[0_0_40px_rgba(16,185,129,0.18)]'
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase tracking-[0.2em] text-slate-400">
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

              <div className="flex-1 flex items-end justify-center gap-4 sm:gap-7 py-8">
                {stacks.map((peg, pegIdx) => {
                  const isSelected = selectedPeg === pegIdx;
                  const canDrop = selectedPeg !== -1 && selectedPeg !== pegIdx;
                  return (
                    <button
                      key={pegIdx}
                      type="button"
                      onClick={() => handlePegClick(pegIdx)}
                      className={cn(
                        'relative w-24 sm:w-28 min-h-[16.5rem] rounded-t-xl border-b-4 pb-2 pt-6 px-2 flex flex-col-reverse items-center transition-all cursor-pointer group focus:outline-none',
                        isSelected
                          ? 'bg-violet-500/15 border-b-violet-400 ring-1 ring-violet-500/40'
                          : canDrop
                            ? 'bg-slate-900/60 border-b-slate-600 hover:bg-violet-500/10 hover:border-b-violet-500'
                            : 'bg-[#080d17] border-b-slate-700 hover:bg-slate-900/70 hover:border-b-violet-500/70'
                      )}
                    >
                      {/* Peg center rod */}
                      <div className="pointer-events-none absolute bottom-1 top-6 w-1.5 rounded-full bg-slate-800/90 z-0" />

                      {/* Blocks */}
                      {peg.map((colorIdx, blockPos) => {
                        const isTopSelected = isSelected && blockPos === peg.length - 1;
                        return (
                          <div
                            key={`${pegIdx}-${blockPos}-${colorIdx}`}
                            style={{ backgroundColor: BLOCK_COLORS[colorIdx] ?? '#ffffff' }}
                            className={cn(
                              'relative z-10 w-4/5 h-5 rounded-md mb-1 border border-white/20 shadow-md transition-transform duration-150',
                              isTopSelected && '-translate-y-3 ring-2 ring-white/80 shadow-lg'
                            )}
                          />
                        );
                      })}

                      {/* Peg index label */}
                      <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 font-mono text-[10px] uppercase tracking-widest text-slate-500 group-hover:text-slate-300">
                        Peg {pegIdx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 text-center text-[11px] font-mono text-slate-500">
                Click any non-empty peg to pick up its top block, then click a destination peg.
              </div>
            </Panel>
          </div>

          {/* Right Column: Target Goal */}
          <div className="lg:col-span-3 flex flex-col">
            <Panel accent="violet" className="flex-1 flex flex-col justify-between min-h-[340px]">
              <div className="text-center">
                <Badge tone="violet">Target Blueprint</Badge>
                <p className="text-[11px] text-slate-500 mt-2">
                  Match exact peg order &amp; vertical stack
                </p>
              </div>

              <div className="flex-1 flex items-end justify-center gap-3 py-8">
                {target.map((peg, pegIdx) => (
                  <div
                    key={pegIdx}
                    className="relative w-14 min-h-[14rem] border-b-2 border-slate-700 pb-1.5 flex flex-col-reverse items-center"
                  >
                    <div className="pointer-events-none absolute bottom-1 top-4 w-1 rounded-full bg-slate-800/70 z-0" />
                    {peg.map((colorIdx, blockPos) => (
                      <div
                        key={`t-${pegIdx}-${blockPos}-${colorIdx}`}
                        style={{ backgroundColor: BLOCK_COLORS[colorIdx] ?? '#ffffff' }}
                        className="relative z-10 w-4/5 h-4 rounded-sm mb-1 border border-white/15 shadow-sm"
                      />
                    ))}
                    <span className="absolute -bottom-6 font-mono text-[10px] text-slate-600">
                      P{pegIdx + 1}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-lg bg-[#06090f] border border-slate-800/80 p-3 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-500">Optimal Par</span>
                <span className="text-violet-400 font-bold">
                  {calcOptimal ? `${minMoves} moves` : 'Unbounded'}
                </span>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* Level Complete Modal */}
      {showWinModal && latestSolved && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0c121e] border border-violet-500/40 shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden">
            <div className="h-1.5 w-full bg-gradient-to-r from-violet-500 via-sky-400 to-emerald-400" />
            <div className="p-7 text-center">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-extrabold text-slate-50 tracking-tight mb-1">
                Target Matched — Level #{latestSolved.level}
              </h2>
              <p className="text-xs text-slate-400 mb-5">
                {latestSolved.blocks} blocks reconstructed
              </p>

              <div className="grid grid-cols-3 gap-2.5 mb-5 text-left">
                <div className="rounded-lg bg-[#06090f] border border-slate-800 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Time</div>
                  <div className="font-mono text-base font-bold text-slate-100 mt-0.5">
                    {formatTimer(latestSolved.seconds)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#06090f] border border-slate-800 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Moves</div>
                  <div className="font-mono text-base font-bold text-slate-100 mt-0.5">
                    {latestSolved.moves}
                    {latestSolved.optimal !== null && (
                      <span className="text-xs text-slate-500">/{latestSolved.optimal}</span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-[#06090f] border border-slate-800 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Efficiency</div>
                  <div
                    className={cn(
                      'font-mono text-base font-bold mt-0.5',
                      latestSolved.efficiency === 100 ? 'text-emerald-400' : 'text-amber-400'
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
                    <span className="font-mono text-xs text-slate-400">
                      +{latestSolved.moves - latestSolved.optimal} moves over optimal (
                      {latestSolved.optimal})
                    </span>
                  )
                ) : (
                  <span className="font-mono text-xs text-slate-500">
                    Optimal solver bypassed for &gt;6 blocks
                  </span>
                )}
              </div>

              <div className="flex gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="flex-1"
                  onClick={handleFinishSession}
                >
                  End Summary
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="flex-1 bg-violet-600 hover:bg-violet-500 border-violet-500/50"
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
