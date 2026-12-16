import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Undo2,
  RotateCcw,
  SkipForward,
  Lightbulb,
  Play,
  Sparkles,
  Trophy,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { GameShell, Panel, Badge, Button } from '@/components/ui/Primitives';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { cn } from '@/lib/cn';

type Operator = '+' | '-' | '*' | '/';
type TargetMode = 'fixed' | 'random';

interface NumberCard {
  id: number;
  val: number;
}

interface ExprNode {
  val: number;
  expr: string;
}

interface PacePoint {
  solve: number;
  elapsed: number;
}

const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

function readNumberBoxPB(): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  return typeof existing.numberbox === 'number' ? existing.numberbox : 0;
}

function updateNumberBoxPB(score: number): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  const best = typeof existing.numberbox === 'number' ? Math.max(existing.numberbox, score) : score;
  writeLocalJSON(ZAPN_PB_KEY, { ...existing, numberbox: best });
  return best;
}

// Exact recursive solver from legacy numberbox.html
function solveExpression(list: ExprNode[], target: number): string | null {
  if (list.length === 1) {
    if (Math.abs(list[0].val - target) < 0.001) return list[0].expr;
    return null;
  }

  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < list.length; j++) {
      if (i === j) continue;

      const remaining = list.filter((_, k) => k !== i && k !== j);
      const a = list[i];
      const b = list[j];

      const candidates: ExprNode[] = [
        { val: a.val + b.val, expr: `(${a.expr} + ${b.expr})` },
        { val: a.val - b.val, expr: `(${a.expr} - ${b.expr})` },
        { val: a.val * b.val, expr: `(${a.expr} * ${b.expr})` },
      ];
      if (Math.abs(b.val) > 1e-9) {
        candidates.push({ val: a.val / b.val, expr: `(${a.expr} / ${b.expr})` });
      }

      for (const item of candidates) {
        const res = solveExpression([...remaining, item], target);
        if (res) return res;
      }
    }
  }
  return null;
}

function generateSolvable(target: number): { nums: number[]; solution: string } {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const nums = Array.from({ length: 4 }, () => Math.floor(Math.random() * 13) + 1);
    const numObjs: ExprNode[] = nums.map((n) => ({ val: n, expr: String(n) }));
    const solution = solveExpression(numObjs, target);
    if (solution) {
      return { nums, solution };
    }
  }
  // Safe mathematically valid fallback
  if (target === 24) {
    return { nums: [12, 8, 2, 2], solution: '((12 / 2) * (8 / 2))' };
  }
  return { nums: [target, 1, 1, 1], solution: `((${target} * 1) * (1 / 1))` };
}

function formatNum(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  if (Number.isInteger(rounded)) return String(rounded);
  return parseFloat(rounded.toFixed(2)).toString();
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function extractFirstStepHint(solution: string): string {
  const match = solution.match(/\(\d+\s*[+\-*/]\s*\d+\)/);
  return match ? `Try combining ${match[0]}` : 'Look for factors or differences near the target.';
}

function NumberBoxChartTooltip({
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
      <div className="text-[var(--text-muted)] mb-0.5">Solve #{Number(label) + 1}</div>
      <div className="font-semibold text-[var(--tone-sky)]">{val} solved</div>
    </div>
  );
}

export function NumberBoxGamePage() {
  const [targetMode, setTargetMode] = useState<TargetMode>('fixed');
  const [active, setActive] = useState(false);
  const [score, setScore] = useState(0);
  const [pb, setPb] = useState<number>(() => readNumberBoxPB());
  const [elapsed, setElapsed] = useState(0);
  const [paceData, setPaceData] = useState<PacePoint[]>([]);

  const [target, setTarget] = useState(24);
  const [initialCards, setInitialCards] = useState<NumberCard[]>([]);
  const [cards, setCards] = useState<NumberCard[]>([]);
  const [history, setHistory] = useState<NumberCard[][]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const [selectedOp, setSelectedOp] = useState<Operator | null>(null);
  const [solutionStr, setSolutionStr] = useState('');
  const [hintText, setHintText] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [modalState, setModalState] = useState<'none' | 'success' | 'skip'>('none');

  const cardIdRef = useRef(1);
  const startTimeRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const targetModeRef = useRef<TargetMode>('fixed');
  const scoreRef = useRef(0);

  useEffect(() => {
    targetModeRef.current = targetMode;
  }, [targetMode]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
    };
  }, []);

  const loadNextLevel = useCallback(() => {
    setModalState('none');
    setHintText(null);
    setWarning(null);
    setSelectedIdx(-1);
    setSelectedOp(null);

    const nextTarget =
      targetModeRef.current === 'random' ? Math.floor(Math.random() * 89) + 10 : 24;
    const puzzle = generateSolvable(nextTarget);
    const createdCards: NumberCard[] = puzzle.nums.map((val) => ({
      id: cardIdRef.current++,
      val,
    }));

    setTarget(nextTarget);
    setInitialCards(createdCards);
    setCards(createdCards);
    setHistory([]);
    setSolutionStr(puzzle.solution);
  }, []);

  const startGame = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }

    scoreRef.current = 0;
    startTimeRef.current = Date.now();
    setActive(true);
    setScore(0);
    setElapsed(0);
    setPaceData([]);

    timerRef.current = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000));
    }, 1000);

    loadNextLevel();
  }, [loadNextLevel]);

  const performOp = useCallback(
    (idx1: number, idx2: number, op: Operator) => {
      const n1 = cards[idx1].val;
      const n2 = cards[idx2].val;
      let res = 0;

      switch (op) {
        case '+':
          res = n1 + n2;
          break;
        case '-':
          res = n1 - n2;
          break;
        case '*':
          res = n1 * n2;
          break;
        case '/':
          if (Math.abs(n2) < 0.0001) {
            setWarning('Cannot divide by zero');
            setSelectedIdx(-1);
            setSelectedOp(null);
            return;
          }
          res = n1 / n2;
          break;
      }

      setWarning(null);
      setHistory((prev) => [...prev, cards]);

      const nextCards = cards.filter((_, i) => i !== idx1 && i !== idx2);
      nextCards.push({ id: cardIdRef.current++, val: res });

      setCards(nextCards);
      setSelectedIdx(-1);
      setSelectedOp(null);

      if (nextCards.length === 1 && Math.abs(res - target) < 0.001) {
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        setPb(updateNumberBoxPB(nextScore));
        const secs = Math.max(1, Math.floor((Date.now() - startTimeRef.current) / 1000));
        setPaceData((prev) => [...prev, { solve: nextScore, elapsed: secs }]);
        setModalState('success');
      }
    },
    [cards, target]
  );

  const handleCardClick = useCallback(
    (idx: number) => {
      if (!active || modalState !== 'none') return;
      setWarning(null);

      if (selectedIdx === -1) {
        setSelectedIdx(idx);
        return;
      }
      if (selectedIdx === idx) {
        setSelectedIdx(-1);
        setSelectedOp(null);
        return;
      }
      if (selectedOp) {
        performOp(selectedIdx, idx, selectedOp);
      } else {
        setSelectedIdx(idx);
      }
    },
    [active, modalState, selectedIdx, selectedOp, performOp]
  );

  const handleSelectOp = useCallback(
    (op: Operator) => {
      if (!active || modalState !== 'none' || selectedIdx === -1) return;
      setSelectedOp(op);
    },
    [active, modalState, selectedIdx]
  );

  const undoMove = useCallback(() => {
    if (!active || modalState !== 'none') return;
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setCards(last);
      setSelectedIdx(-1);
      setSelectedOp(null);
      setWarning(null);
      return prev.slice(0, -1);
    });
  }, [active, modalState]);

  const resetCards = useCallback(() => {
    if (!active || modalState !== 'none') return;
    setCards(initialCards);
    setHistory([]);
    setSelectedIdx(-1);
    setSelectedOp(null);
    setWarning(null);
  }, [active, modalState, initialCards]);

  const revealHint = useCallback(() => {
    if (!active || modalState !== 'none' || !solutionStr) return;
    setHintText(extractFirstStepHint(solutionStr));
  }, [active, modalState, solutionStr]);

  const skipLevel = useCallback(() => {
    if (!active || modalState !== 'none') return;
    setModalState('skip');
  }, [active, modalState]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!active) return;
      if (modalState !== 'none') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          loadNextLevel();
        }
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleSelectOp('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handleSelectOp('-');
      } else if (e.key === '*' || e.key.toLowerCase() === 'x') {
        e.preventDefault();
        handleSelectOp('*');
      } else if (e.key === '/') {
        e.preventDefault();
        handleSelectOp('/');
      } else if (e.key === 'Backspace' || (e.key.toLowerCase() === 'z' && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        undoMove();
      } else if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (idx < cards.length) {
          e.preventDefault();
          handleCardClick(idx);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, modalState, cards.length, handleSelectOp, undoMove, handleCardClick, loadNextLevel]);

  const isDeadEnd = active && modalState === 'none' && cards.length === 1 && Math.abs(cards[0].val - target) >= 0.001;

  return (
    <GameShell
      title="Number Box"
      category="Mental Math"
      backTo="/zap-n"
      accentTone="cyan"
      hud={
        <div className="flex items-center gap-3.5 sm:gap-4 text-xs font-mono">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">Time</span>
            <span className="font-bold text-[var(--text-primary)] tabular-nums">
              {formatElapsed(elapsed)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">Solved</span>
            <span className="font-bold text-[var(--tone-sky)] tabular-nums">{score}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
            <span className="text-[var(--text-muted)] uppercase text-[10px]">PB</span>
            <span className="font-bold text-[var(--tone-amber)] tabular-nums">{pb}</span>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Shortcuts: 1–4 select card · + − * / operator · Z / Backspace undo · Enter next puzzle
        </span>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Setup & Telemetry */}
        <div className="lg:col-span-4 space-y-5">
          <Panel accent="cyan" className="space-y-5">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                Game Setup
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Every generated hand is verified solvable by the recursive expression engine.
              </p>
            </div>

            <div>
              <div className="flex justify-between text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2">
                <span>Target Number</span>
                <span className="text-[var(--tone-sky)]">
                  {targetMode === 'fixed' ? 'Fixed (24)' : 'Random (10–99)'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetMode('fixed')}
                  className={cn(
                    'min-h-[44px] py-2 rounded-xl text-xs font-bold uppercase tracking-[0.14em] border transition-all cursor-pointer',
                    targetMode === 'fixed'
                      ? 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]'
                      : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  )}
                >
                  24
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('random')}
                  className={cn(
                    'min-h-[44px] py-2 rounded-xl text-xs font-bold uppercase tracking-[0.14em] border transition-all cursor-pointer',
                    targetMode === 'random'
                      ? 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]'
                      : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  )}
                >
                  Random
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                How to Play
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Combine <strong className="text-[var(--text-primary)]">all 4 numbers</strong> to hit the target.
                Select a number → pick an operator → tap the second number.
              </p>
            </div>

            <Button variant="emerald" size="lg" onClick={startGame} className="w-full min-h-[44px]">
              <Play className="w-4 h-4" />
              {active ? 'Restart Session' : 'Start Session'}
            </Button>
          </Panel>

          <Panel className="h-48 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Solve Pace
              </span>
              <span className="text-[10px] font-mono font-semibold text-[var(--tone-sky)]">
                {score > 0 && elapsed > 0
                  ? `${((score / elapsed) * 60).toFixed(1)} / min`
                  : '—'}
              </span>
            </div>
            <div className="flex-1 min-h-0">
              {paceData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={paceData} margin={{ top: 6, right: 6, bottom: 0, left: -24 }}>
                    <defs>
                      <linearGradient id="nbGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--tone-sky)" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="var(--tone-sky)" stopOpacity={0} />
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
                      content={<NumberBoxChartTooltip />}
                    />
                    <Area
                      type="monotone"
                      dataKey="solve"
                      stroke="var(--tone-sky)"
                      strokeWidth={2}
                      fill="url(#nbGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                  Solve puzzles to plot pace curve
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Right Stage */}
        <div className={cn('lg:col-span-8', active && 'order-first lg:order-none')}>
          <Panel className="min-h-[460px] sm:min-h-[480px] flex flex-col items-center justify-between py-6 sm:py-8 relative overflow-hidden">
            {/* Target Header */}
            <div className="text-center">
              <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-1">
                Target Value
              </div>
              <div className="font-mono text-5xl sm:text-6xl font-black text-[var(--text-primary)] tabular-nums">
                {target}
              </div>
            </div>

            {/* Cards Area */}
            <div className="w-full max-w-xl my-6 sm:my-8">
              {!active ? (
                <div className="text-center py-10 sm:py-12 space-y-3">
                  <p className="font-mono text-sm text-[var(--text-secondary)]">
                    Press Start Session to generate a solvable 4-card hand
                  </p>
                </div>
              ) : (
                <div
                  className={cn(
                    'grid gap-3 sm:gap-4 mx-auto',
                    cards.length === 4 && 'grid-cols-2 sm:grid-cols-4',
                    cards.length === 3 && 'grid-cols-3 max-w-md',
                    cards.length === 2 && 'grid-cols-2 max-w-xs',
                    cards.length === 1 && 'grid-cols-1 max-w-[140px]'
                  )}
                >
                  {cards.map((card, idx) => {
                    const isSelected = selectedIdx === idx;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => handleCardClick(idx)}
                        className={cn(
                          'aspect-square rounded-2xl border-2 font-mono text-3xl sm:text-4xl font-extrabold flex flex-col items-center justify-center relative transition-all cursor-pointer select-none active:scale-95',
                          isSelected
                            ? 'bg-sky-600 border-sky-400/70 text-white scale-105 shadow-md'
                            : 'bg-[var(--bg-inset)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--tone-sky-border)] hover:bg-[var(--bg-surface-hover)] hover:-translate-y-0.5'
                        )}
                      >
                        <span
                          className={cn(
                            'absolute top-2 left-2.5 text-[10px] font-mono',
                            isSelected ? 'text-white/80' : 'text-[var(--text-muted)]'
                          )}
                        >
                          {idx + 1}
                        </span>
                        {formatNum(card.val)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Feedback Banners */}
              {warning && (
                <div className="mt-4 flex items-center justify-center gap-2 text-xs font-mono text-[var(--tone-rose)]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {warning}
                </div>
              )}

              {isDeadEnd && (
                <div className="mt-4 text-center text-xs font-mono text-[var(--tone-amber)]">
                  Reached {formatNum(cards[0].val)} instead of {target}. Press Undo or Reset to retry.
                </div>
              )}

              {hintText && (
                <div className="mt-4 mx-auto max-w-sm rounded-xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-3.5 py-2 text-center text-xs font-mono text-[var(--tone-amber)]">
                  Hint: {hintText}
                </div>
              )}
            </div>

            {/* Operators & Action Row */}
            <div className="w-full flex flex-col items-center gap-4 sm:gap-5">
              <div className="flex items-center gap-3">
                {(
                  [
                    { op: '+', label: '+' },
                    { op: '-', label: '−' },
                    { op: '*', label: '×' },
                    { op: '/', label: '÷' },
                  ] as const
                ).map(({ op, label }) => {
                  const isOpSelected = selectedOp === op;
                  return (
                    <button
                      key={op}
                      type="button"
                      disabled={!active || selectedIdx === -1}
                      onClick={() => handleSelectOp(op)}
                      className={cn(
                        'w-14 h-14 rounded-xl font-mono text-2xl font-black border transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed',
                        isOpSelected
                          ? 'bg-[var(--accent)] border-[var(--accent-border)] text-[var(--accent-fg)] scale-105 shadow-sm'
                          : 'bg-[var(--bg-inset)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--tone-sky-border)] hover:bg-[var(--bg-surface-hover)]'
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] px-3.5"
                  onClick={undoMove}
                  disabled={!active || history.length === 0}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Undo
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] px-3.5"
                  onClick={resetCards}
                  disabled={!active || history.length === 0}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] px-3.5"
                  onClick={revealHint}
                  disabled={!active || hintText !== null}
                >
                  <Lightbulb className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
                  Hint
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={skipLevel}
                  disabled={!active}
                  className="min-h-[44px] px-3.5 hover:text-[var(--tone-rose)]"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Skip &amp; Show Answer
                </Button>
              </div>
            </div>

            {/* Result Modal Overlay */}
            {modalState !== 'none' && (
              <div className="absolute inset-0 z-20 bg-[var(--bg-overlay)] backdrop-blur-md flex items-center justify-center p-4 sm:p-6">
                <div className="w-full max-w-md rounded-2xl glass-modal p-6 sm:p-7 text-center space-y-5 relative overflow-hidden">
                  <div
                    className={cn(
                      'absolute top-0 left-0 right-0 h-1.5',
                      modalState === 'success' ? 'bg-[var(--tone-emerald)]' : 'bg-[var(--tone-amber)]'
                    )}
                  />
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] mx-auto">
                    {modalState === 'success' ? (
                      <Sparkles className="w-6 h-6 text-[var(--tone-emerald)]" />
                    ) : (
                      <SkipForward className="w-6 h-6 text-[var(--tone-amber)]" />
                    )}
                  </div>
                  <div>
                    <Badge tone={modalState === 'success' ? 'emerald' : 'amber'}>
                      {modalState === 'success' ? 'Target Reached' : 'Puzzle Skipped'}
                    </Badge>
                    <h3 className="font-editorial text-2xl font-medium text-[var(--text-primary)] mt-2">
                      {modalState === 'success' ? 'Solved!' : 'Reference Solution'}
                    </h3>
                  </div>

                  <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-4">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-1.5">
                      Verified Expression (= {target})
                    </div>
                    <div className="font-mono text-lg font-bold text-[var(--tone-sky)] break-words">
                      {solutionStr}
                    </div>
                  </div>

                  <Button
                    variant={modalState === 'success' ? 'emerald' : 'primary'}
                    size="lg"
                    onClick={loadNextLevel}
                    className="w-full min-h-[44px]"
                  >
                    Next Puzzle
                    <ArrowRight className="w-4 h-4" />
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
