import { useCallback, useId, useMemo, useRef, useState } from 'react';
import {
  GitBranch,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RotateCcw,
  ClipboardCheck,
  Trophy,
  Play,
  Sparkles,
} from 'lucide-react';
import { GameShell, Panel, Badge, Button, MetricTile } from '@/components/ui/Primitives';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { cn } from '@/lib/cn';

type ShapeProp = 'square' | 'circle' | 'triangle' | 'diamond';
type ColorProp = '#ef4444' | '#3b82f6' | '#22c55e' | '#eab308';
type PatternProp = 'none' | 'stripe' | 'dot' | 'grid';
type BorderProp = 'none' | 'thin' | 'thick' | 'double';
type PropKey = 'shape' | 'color' | 'pattern' | 'border';

interface FigureProps {
  shape: ShapeProp;
  color: ColorProp;
  pattern: PatternProp;
  border: BorderProp;
}

interface MoveLog {
  id: number;
  guess: FigureProps;
  score: number;
  totalProps: number;
  valid: boolean;
  eliminated: number;
  remaining: number;
}

interface RoundSummary {
  round: number;
  moves: number;
  logicErrors: number;
  logicScore: number;
}

const PROPS: {
  shapes: ShapeProp[];
  colors: ColorProp[];
  patterns: PatternProp[];
  borders: BorderProp[];
} = {
  shapes: ['square', 'circle', 'triangle', 'diamond'],
  colors: ['#ef4444', '#3b82f6', '#22c55e', '#eab308'],
  patterns: ['none', 'stripe', 'dot', 'grid'],
  borders: ['none', 'thin', 'thick', 'double'],
};

const COLOR_NAMES: Record<ColorProp, string> = {
  '#ef4444': 'Red',
  '#3b82f6': 'Blue',
  '#22c55e': 'Green',
  '#eab308': 'Yellow',
};

const MAX_ROUNDS = 3;
const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

function readFigurePB(): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  return typeof existing.figureitout === 'number' ? existing.figureitout : 0;
}

function updateFigurePB(score: number): number {
  const existing = readLocalJSON<Record<string, number>>(ZAPN_PB_KEY, {});
  const best =
    typeof existing.figureitout === 'number' ? Math.max(existing.figureitout, score) : score;
  writeLocalJSON(ZAPN_PB_KEY, { ...existing, figureitout: best });
  return best;
}

class LogicEngine {
  candidates: FigureProps[] = [];
  activeProps: PropKey[] = [];

  init(round: number) {
    this.activeProps = ['shape', 'color'];
    if (round > 1) this.activeProps.push('pattern');
    if (round > 2) this.activeProps.push('border');

    this.candidates = [];
    const shapes = PROPS.shapes;
    const colors = PROPS.colors;
    const patterns: PatternProp[] = round > 1 ? PROPS.patterns : ['none'];
    const borders: BorderProp[] = round > 2 ? PROPS.borders : ['none'];

    for (const s of shapes) {
      for (const c of colors) {
        for (const p of patterns) {
          for (const b of borders) {
            this.candidates.push({ shape: s, color: c, pattern: p, border: b });
          }
        }
      }
    }
  }

  matches(a: FigureProps, b: FigureProps): boolean {
    return (
      a.shape === b.shape &&
      a.color === b.color &&
      a.pattern === b.pattern &&
      a.border === b.border
    );
  }

  isValidMove(guess: FigureProps): boolean {
    return this.candidates.some((c) => this.matches(c, guess));
  }

  calcScore(guess: FigureProps, target: FigureProps): number {
    let score = 0;
    if (guess.shape === target.shape) score += 1;
    if (guess.color === target.color) score += 1;
    if (this.activeProps.includes('pattern') && guess.pattern === target.pattern) score += 1;
    if (this.activeProps.includes('border') && guess.border === target.border) score += 1;
    return score;
  }

  filter(guess: FigureProps, score: number): number {
    this.candidates = this.candidates.filter((c) => this.calcScore(guess, c) === score);
    return this.candidates.length;
  }
}

function FigurePreview({
  figure,
  size = 150,
  className,
}: {
  figure: FigureProps;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const s = size / 100;
  const center = 50 * s;
  const radius = 34 * s;
  const patternUrl = figure.pattern !== 'none' ? `url(#${uid}-${figure.pattern})` : 'none';
  const patternInk = figure.color === '#eab308' ? 'rgba(28, 27, 24, 0.34)' : 'rgba(255, 255, 255, 0.55)';

  const strokeWidth =
    figure.border === 'thick'
      ? 6 * s
      : figure.border === 'thin'
        ? 2.4 * s
        : figure.border === 'double'
          ? 2.2 * s
          : 0;
  const strokeColor = figure.border === 'none' ? 'none' : 'var(--text-primary)';
  const baseScale = figure.border === 'double' ? 0.9 : 1;

  const renderShape = (fill: string, stroke: string, sw: number, scale = 1) => {
    const r = radius * scale;
    if (figure.shape === 'circle') {
      return (
        <circle
          cx={center}
          cy={center}
          r={r}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      );
    }
    if (figure.shape === 'square') {
      const dim = r * 1.6;
      const offset = (size - dim) / 2;
      return (
        <rect
          x={offset}
          y={offset}
          width={dim}
          height={dim}
          rx={4 * s}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      );
    }
    if (figure.shape === 'triangle') {
      const w = r * 1.9;
      const points = `${center},${center - r} ${center - w / 2},${center + r / 1.45} ${center + w / 2},${center + r / 1.45}`;
      return (
        <polygon
          points={points}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeLinejoin="round"
        />
      );
    }
    const d = r * 1.85;
    const points = `${center},${center - d / 2} ${center + d / 2},${center} ${center},${center + d / 2} ${center - d / 2},${center}`;
    return (
      <polygon
        points={points}
        fill={fill}
        stroke={stroke}
        strokeWidth={sw}
        strokeLinejoin="round"
      />
    );
  };

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={cn('w-full h-full', className)}>
      <defs>
        <pattern
          id={`${uid}-stripe`}
          patternUnits="userSpaceOnUse"
          width={10 * s}
          height={10 * s}
          patternTransform="rotate(45)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2={10 * s}
            stroke={patternInk}
            strokeWidth={3.5 * s}
          />
        </pattern>
        <pattern
          id={`${uid}-dot`}
          patternUnits="userSpaceOnUse"
          width={10 * s}
          height={10 * s}
        >
          <circle cx={5 * s} cy={5 * s} r={2.2 * s} fill={patternInk} />
        </pattern>
        <pattern
          id={`${uid}-grid`}
          patternUnits="userSpaceOnUse"
          width={10 * s}
          height={10 * s}
        >
          <path
            d={`M ${10 * s} 0 L 0 0 0 ${10 * s}`}
            fill="none"
            stroke={patternInk}
            strokeWidth={2 * s}
          />
        </pattern>
      </defs>

      {renderShape(figure.color, 'none', 0, baseScale)}
      {renderShape(patternUrl, strokeColor, strokeWidth, baseScale)}
      {figure.border === 'double' && renderShape('none', 'var(--text-primary)', 2.2 * s, 1.12)}
    </svg>
  );
}

function ShapeIcon({ shape }: { shape: ShapeProp }) {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current">
      {shape === 'square' && <rect x="4" y="4" width="16" height="16" rx="2.5" />}
      {shape === 'circle' && <circle cx="12" cy="12" r="8.5" />}
      {shape === 'triangle' && <polygon points="12,3.5 21,19.5 3,19.5" />}
      {shape === 'diamond' && <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" />}
    </svg>
  );
}

function PatternIcon({ pattern }: { pattern: PatternProp }) {
  if (pattern === 'none') {
    return <span className="text-[10px] font-mono uppercase">Solid</span>;
  }
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-current" fill="none" strokeWidth="2">
      {pattern === 'stripe' && (
        <>
          <line x1="4" y1="20" x2="20" y2="4" />
          <line x1="4" y1="12" x2="12" y2="4" />
          <line x1="12" y1="20" x2="20" y2="12" />
        </>
      )}
      {pattern === 'dot' && (
        <>
          <circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="17" cy="7" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="7" cy="17" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="17" cy="17" r="1.5" fill="currentColor" stroke="none" />
        </>
      )}
      {pattern === 'grid' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="1" />
          <line x1="12" y1="4" x2="12" y2="20" />
          <line x1="4" y1="12" x2="20" y2="12" />
        </>
      )}
    </svg>
  );
}

function BorderIcon({ border }: { border: BorderProp }) {
  if (border === 'none') {
    return <span className="text-[10px] font-mono uppercase">None</span>;
  }
  if (border === 'thin') {
    return <div className="w-5 h-5 rounded border border-current" />;
  }
  if (border === 'thick') {
    return <div className="w-5 h-5 rounded border-[3px] border-current" />;
  }
  return <div className="w-5 h-5 rounded border-4 border-double border-current" />;
}

const DEFAULT_CURRENT: FigureProps = {
  shape: 'square',
  color: '#ef4444',
  pattern: 'none',
  border: 'none',
};

export function FigureItOutGamePage() {
  const engineRef = useRef<LogicEngine>(new LogicEngine());
  const moveIdRef = useRef(1);

  const [phase, setPhase] = useState<'start' | 'playing' | 'won' | 'analysis' | 'complete'>('start');
  const [round, setRound] = useState(1);
  const [possibilities, setPossibilities] = useState(16);
  const [target, setTarget] = useState<FigureProps>(DEFAULT_CURRENT);
  const [current, setCurrent] = useState<FigureProps>(DEFAULT_CURRENT);
  const [roundLog, setRoundLog] = useState<MoveLog[]>([]);
  const [completedRounds, setCompletedRounds] = useState<RoundSummary[]>([]);
  const [errorFlash, setErrorFlash] = useState(false);
  const [pb, setPb] = useState<number>(() => readFigurePB());

  const initRound = useCallback((roundNum: number) => {
    const engine = engineRef.current;
    engine.init(roundNum);

    const pickIdx = Math.floor(Math.random() * engine.candidates.length);
    const pickedTarget = { ...engine.candidates[pickIdx] };

    setRound(roundNum);
    setTarget(pickedTarget);
    setCurrent({
      shape: 'square',
      color: '#ef4444',
      pattern: 'none',
      border: 'none',
    });
    setRoundLog([]);
    setPossibilities(engine.candidates.length);
    setErrorFlash(false);
    setPhase('playing');
  }, []);

  const startGame = useCallback(() => {
    setCompletedRounds([]);
    initRound(1);
  }, [initRound]);

  const submitGuess = useCallback(() => {
    if (phase !== 'playing') return;
    const engine = engineRef.current;
    const guess: FigureProps = {
      shape: current.shape,
      color: current.color,
      pattern: round > 1 ? current.pattern : 'none',
      border: round > 2 ? current.border : 'none',
    };

    const score = engine.calcScore(guess, target);
    const totalProps = engine.activeProps.length;
    const isLogicallyValid = engine.isValidMove(guess);
    const optionsBefore = engine.candidates.length;
    const optionsAfter = engine.filter(guess, score);

    const logItem: MoveLog = {
      id: moveIdRef.current++,
      guess,
      score,
      totalProps,
      valid: isLogicallyValid,
      eliminated: optionsBefore - optionsAfter,
      remaining: optionsAfter,
    };

    setRoundLog((prev) => [...prev, logItem]);
    setPossibilities(optionsAfter);

    if (score === totalProps) {
      setPhase('won');
    } else if (!isLogicallyValid) {
      setErrorFlash(true);
      window.setTimeout(() => setErrorFlash(false), 350);
    }
  }, [phase, current, round, target]);

  const currentRoundLogicScore = useMemo(() => {
    if (roundLog.length === 0) return 100;
    const errors = roundLog.filter((l) => !l.valid).length;
    return Math.round(((roundLog.length - errors) / roundLog.length) * 100);
  }, [roundLog]);

  const openAnalysis = () => {
    setPhase('analysis');
  };

  const advanceAfterAnalysis = () => {
    const errors = roundLog.filter((l) => !l.valid).length;
    const summary: RoundSummary = {
      round,
      moves: roundLog.length,
      logicErrors: errors,
      logicScore: currentRoundLogicScore,
    };
    const nextCompleted = [...completedRounds, summary];
    setCompletedRounds(nextCompleted);

    if (round >= MAX_ROUNDS) {
      const avgLogic = Math.round(
        nextCompleted.reduce((acc, r) => acc + r.logicScore, 0) / nextCompleted.length
      );
      setPb(updateFigurePB(avgLogic));
      setPhase('complete');
    } else {
      initRound(round + 1);
    }
  };

  const sessionAvgScore = useMemo(() => {
    if (completedRounds.length === 0) return 0;
    return Math.round(
      completedRounds.reduce((acc, r) => acc + r.logicScore, 0) / completedRounds.length
    );
  }, [completedRounds]);

  const totalSessionMoves = useMemo(
    () => completedRounds.reduce((acc, r) => acc + r.moves, 0),
    [completedRounds]
  );

  const totalSessionErrors = useMemo(
    () => completedRounds.reduce((acc, r) => acc + r.logicErrors, 0),
    [completedRounds]
  );

  return (
    <GameShell
      title="Figure It Out"
      category="Inductive Logic"
      backTo="/zap-n"
      accentTone="violet"
      hud={
        <div className="flex items-center gap-3.5 sm:gap-4 text-xs font-mono">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">Possibilities</span>
            <span
              className={cn(
                'font-bold tabular-nums',
                possibilities === 1 ? 'text-[var(--tone-emerald)]' : 'text-[var(--text-primary)]'
              )}
            >
              {phase === 'start' ? '—' : possibilities}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)] uppercase text-[10px]">Round</span>
            <span className="font-bold text-[var(--tone-violet)] tabular-nums">
              {round}/{MAX_ROUNDS}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
            <span className="text-[var(--text-muted)] uppercase text-[10px]">PB</span>
            <span className="font-bold text-[var(--tone-amber)] tabular-nums">{pb}%</span>
          </div>
        </div>
      }
      footerHint={
        <span className="hidden sm:inline">
          Deduce the hidden figure in 3 progressive rounds · Round 1: Shape+Color · Round 2: +Pattern · Round 3: +Border
        </span>
      }
    >
      {phase === 'start' && (
        <div className="max-w-lg mx-auto">
          <Panel accent="violet" className="text-center py-8 sm:py-10 space-y-6">
            <div className="w-14 h-14 rounded-2xl bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] flex items-center justify-center mx-auto text-[var(--tone-violet)]">
              <GitBranch className="w-7 h-7" />
            </div>
            <div>
              <Badge tone="violet" className="mb-2">
                Constraint Satisfaction Engine
              </Badge>
              <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[var(--text-primary)] tracking-tight">
                Logic Engine
              </h2>
              <p className="mt-3 text-sm text-[var(--text-secondary)] leading-relaxed max-w-md mx-auto">
                Construct candidate figures to deduce the hidden target. After every guess, the
                green pips reveal how many attributes match exactly—and the engine audits whether
                your move was logically consistent with all prior clues.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 text-left">
              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-2.5 sm:p-3">
                <div className="text-[10px] font-mono text-[var(--tone-violet)] uppercase">Round 1</div>
                <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5">16 States</div>
                <div className="text-[11px] text-[var(--text-muted)]">Shape, Color</div>
              </div>
              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-2.5 sm:p-3">
                <div className="text-[10px] font-mono text-[var(--tone-violet)] uppercase">Round 2</div>
                <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5">64 States</div>
                <div className="text-[11px] text-[var(--text-muted)]">+ Pattern</div>
              </div>
              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-2.5 sm:p-3">
                <div className="text-[10px] font-mono text-[var(--tone-violet)] uppercase">Round 3</div>
                <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5">256 States</div>
                <div className="text-[11px] text-[var(--text-muted)]">+ Border</div>
              </div>
            </div>
            <Button variant="primary" size="lg" onClick={startGame} className="w-full min-h-[44px]">
              <Play className="w-4 h-4" />
              Start Analysis
            </Button>
          </Panel>
        </div>
      )}

      {(phase === 'playing' || phase === 'won') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Left Column: Property Controls */}
          <div className="lg:col-span-4 order-2 lg:order-none space-y-3">
            <Panel padded={false} className="p-3 sm:p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2 sm:mb-3">
                1. Shape
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PROPS.shapes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={phase !== 'playing'}
                    onClick={() => setCurrent((prev) => ({ ...prev, shape: s }))}
                    title={s}
                    className={cn(
                      'min-h-[44px] h-11 sm:h-auto sm:aspect-square rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer disabled:opacity-50',
                      current.shape === s
                        ? 'border-[var(--tone-violet)] bg-[var(--tone-violet-soft)] text-[var(--tone-violet)] -translate-y-0.5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <ShapeIcon shape={s} />
                  </button>
                ))}
              </div>
            </Panel>

            <Panel padded={false} className="p-3 sm:p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2 sm:mb-3">
                2. Color
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PROPS.colors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={phase !== 'playing'}
                    onClick={() => setCurrent((prev) => ({ ...prev, color: c }))}
                    title={COLOR_NAMES[c]}
                    className={cn(
                      'min-h-[44px] h-11 sm:h-auto sm:aspect-square rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer disabled:opacity-50',
                      current.color === c
                        ? 'border-[var(--tone-violet)] bg-[var(--tone-violet-soft)] -translate-y-0.5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    <span
                      className="w-6 h-6 rounded-full border border-black/15 shadow-inner"
                      style={{ backgroundColor: c }}
                    />
                  </button>
                ))}
              </div>
            </Panel>

            <Panel
              padded={false}
              className={cn('p-3 sm:p-4 transition-opacity', round < 2 && 'opacity-40 pointer-events-none')}
            >
              <div className="flex items-center justify-between mb-2 sm:mb-3">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  3. Pattern
                </span>
                {round < 2 && <Badge tone="neutral">Round 2</Badge>}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PROPS.patterns.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={phase !== 'playing' || round < 2}
                    onClick={() => setCurrent((prev) => ({ ...prev, pattern: p }))}
                    title={p}
                    className={cn(
                      'min-h-[44px] h-11 sm:h-auto sm:aspect-square rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer',
                      current.pattern === p
                        ? 'border-[var(--tone-violet)] bg-[var(--tone-violet-soft)] text-[var(--tone-violet)] -translate-y-0.5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <PatternIcon pattern={p} />
                  </button>
                ))}
              </div>
            </Panel>

            <Panel
              padded={false}
              className={cn('p-3 sm:p-4 transition-opacity', round < 3 && 'opacity-40 pointer-events-none')}
            >
              <div className="flex items-center justify-between mb-2 sm:mb-3">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  4. Border
                </span>
                {round < 3 && <Badge tone="neutral">Round 3</Badge>}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PROPS.borders.map((b) => (
                  <button
                    key={b}
                    type="button"
                    disabled={phase !== 'playing' || round < 3}
                    onClick={() => setCurrent((prev) => ({ ...prev, border: b }))}
                    title={b}
                    className={cn(
                      'min-h-[44px] h-11 sm:h-auto sm:aspect-square rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer',
                      current.border === b
                        ? 'border-[var(--tone-violet)] bg-[var(--tone-violet-soft)] text-[var(--tone-violet)] -translate-y-0.5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <BorderIcon border={b} />
                  </button>
                ))}
              </div>
            </Panel>
          </div>

          {/* Center Column: Construction & Hidden Target */}
          <div className="lg:col-span-4 order-first lg:order-none">
            <Panel accent="violet" className="h-full flex flex-col items-center justify-between py-4 sm:py-6 relative">
              {/* Target Card */}
              <div className="w-full flex items-center justify-between mb-3 sm:mb-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] block">
                    Construction
                  </span>
                  <span className="text-xs font-mono text-[var(--text-secondary)] capitalize">
                    {current.shape} · {COLOR_NAMES[current.color]}
                    {round > 1 ? ` · ${current.pattern}` : ''}
                    {round > 2 ? ` · ${current.border}` : ''}
                  </span>
                </div>

                <div className="flex flex-col items-center">
                  <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-1">
                    Target
                  </span>
                  <div
                    className={cn(
                      'w-14 h-14 sm:w-16 sm:h-16 rounded-xl border-2 flex items-center justify-center overflow-hidden transition-all duration-500 bg-[var(--bg-inset)]',
                      phase === 'won'
                        ? 'border-[var(--tone-emerald)] shadow-sm'
                        : 'border-[var(--border-strong)]'
                    )}
                  >
                    {phase === 'won' ? (
                      <FigurePreview figure={target} size={80} />
                    ) : (
                      <HelpCircle className="w-6 h-6 sm:w-7 sm:h-7 text-[var(--text-muted)]" />
                    )}
                  </div>
                </div>
              </div>

              {/* Main Preview */}
              <div className="w-44 h-44 sm:w-56 sm:h-56 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center p-4 my-2 sm:my-4">
                <FigurePreview
                  figure={{
                    shape: current.shape,
                    color: current.color,
                    pattern: round > 1 ? current.pattern : 'none',
                    border: round > 2 ? current.border : 'none',
                  }}
                  size={150}
                />
              </div>

              {/* Action Button */}
              <div className="w-full space-y-2 mt-2 sm:mt-0">
                {phase === 'playing' ? (
                  <Button
                    variant={errorFlash ? 'danger' : 'primary'}
                    size="lg"
                    onClick={submitGuess}
                    className="w-full min-h-[44px]"
                  >
                    {errorFlash ? 'Logically Impossible Guess!' : 'Check Match'}
                  </Button>
                ) : (
                  <Button variant="emerald" size="lg" onClick={openAnalysis} className="w-full min-h-[44px]">
                    <ClipboardCheck className="w-4 h-4" />
                    Analyze Round
                  </Button>
                )}
              </div>
            </Panel>
          </div>

          {/* Right Column: Logic Stream */}
          <div className="lg:col-span-4 order-3 lg:order-none">
            <Panel className="h-full flex flex-col max-h-[460px] lg:max-h-[540px]">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                  Logic Stream
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {roundLog.length} {roundLog.length === 1 ? 'guess' : 'guesses'}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {roundLog.length === 0 ? (
                  <div className="h-32 sm:h-40 flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                    Awaiting first hypothesis...
                  </div>
                ) : (
                  [...roundLog].reverse().map((entry, revIdx) => {
                    const attemptNum = roundLog.length - revIdx;
                    return (
                      <div
                        key={entry.id}
                        className={cn(
                          'rounded-xl p-3 border flex items-center justify-between',
                          entry.score === entry.totalProps
                            ? 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)]'
                            : entry.valid
                              ? 'bg-[var(--bg-inset)] border-[var(--border-subtle)]'
                              : 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[11px] text-[var(--text-muted)] w-5">
                            #{attemptNum}
                          </span>
                          <div className="w-10 h-10 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-1 shrink-0">
                            <FigurePreview figure={entry.guess} size={40} />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-[var(--text-primary)]">
                              {entry.score}/{entry.totalProps} Match
                            </div>
                            <div className="text-[10px] font-mono text-[var(--text-muted)]">
                              {entry.remaining} left
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {Array.from({ length: entry.totalProps }).map((_, pipIdx) => (
                            <span
                              key={pipIdx}
                              className={cn(
                                'w-2.5 h-2.5 rounded-full',
                                pipIdx < entry.score
                                  ? 'bg-[var(--tone-emerald)]'
                                  : 'bg-[var(--border-strong)]'
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}

      {phase === 'analysis' && (
        <Panel accent="violet" className="max-w-3xl mx-auto space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <Badge tone="violet" className="mb-1.5">
                Round {round} of {MAX_ROUNDS} Audit
              </Badge>
              <h2 className="font-editorial text-2xl font-medium text-[var(--text-primary)]">
                Round Analysis
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Each move is evaluated against the remaining logically valid state space.
              </p>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Logic Score
              </div>
              <div
                className={cn(
                  'font-mono text-3xl font-black tabular-nums',
                  currentRoundLogicScore === 100
                    ? 'text-[var(--tone-emerald)]'
                    : currentRoundLogicScore > 70
                      ? 'text-[var(--tone-amber)]'
                      : 'text-[var(--tone-rose)]'
                )}
              >
                {currentRoundLogicScore}%
              </div>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[50vh] overflow-y-auto pr-1">
            {roundLog.map((log, idx) => {
              const isSolved = log.score === log.totalProps;
              return (
                <div
                  key={log.id}
                  className={cn(
                    'p-3.5 rounded-xl border flex items-center justify-between gap-4',
                    log.valid
                      ? 'bg-[var(--bg-inset)] border-[var(--border-subtle)]'
                      : 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
                  )}
                >
                  <div className="flex items-center gap-3.5">
                    <span className="font-mono text-xs font-bold text-[var(--text-muted)] w-6">
                      #{idx + 1}
                    </span>
                    <div className="w-11 h-11 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-strong)] p-1 shrink-0">
                      <FigurePreview figure={log.guess} size={44} />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-0.5">
                        {isSolved ? (
                          <Badge tone="sky">
                            <CheckCircle2 className="w-3 h-3" />
                            Solved
                          </Badge>
                        ) : log.valid ? (
                          <Badge tone="emerald">Optimal</Badge>
                        ) : (
                          <Badge tone="rose">
                            <AlertCircle className="w-3 h-3" />
                            Logic Error
                          </Badge>
                        )}
                        <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                          {log.score}/{log.totalProps} matched
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        Eliminated{' '}
                        <span className="text-[var(--text-primary)] font-bold font-mono">
                          {log.eliminated}
                        </span>{' '}
                        possibilities
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Remaining
                    </div>
                    <div className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                      {log.remaining}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
            <Button
              variant="primary"
              size="lg"
              onClick={advanceAfterAnalysis}
              className="min-h-[44px] w-full sm:w-auto"
            >
              {round >= MAX_ROUNDS ? 'Finish Assessment' : `Proceed to Round ${round + 1}`}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Panel>
      )}

      {phase === 'complete' && (
        <div className="max-w-xl mx-auto">
          <Panel accent="emerald" className="text-center py-8 space-y-6">
            <div className="w-12 h-12 rounded-2xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] flex items-center justify-center mx-auto text-[var(--tone-emerald)]">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <Badge tone="emerald" className="mb-2">
                3-Round Assessment Complete
              </Badge>
              <div className="font-mono text-5xl font-black text-[var(--text-primary)] tabular-nums mt-1">
                {sessionAvgScore}%
              </div>
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)] mt-1">
                Average Logic Consistency
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              <MetricTile label="Total Guesses" value={totalSessionMoves} tone="sky" />
              <MetricTile
                label="Logic Errors"
                value={totalSessionErrors}
                tone={totalSessionErrors === 0 ? 'emerald' : 'rose'}
              />
              <MetricTile label="Personal Best" value={`${pb}%`} tone="amber" />
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-left">
              {completedRounds.map((r) => (
                <div
                  key={r.round}
                  className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3"
                >
                  <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">
                    Round {r.round}
                  </div>
                  <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
                    {r.logicScore}%
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {r.moves} moves · {r.logicErrors} err
                  </div>
                </div>
              ))}
            </div>

            <Button variant="primary" size="lg" onClick={startGame} className="w-full min-h-[44px]">
              <RotateCcw className="w-4 h-4" />
              Run New Assessment
            </Button>
          </Panel>
        </div>
      )}
    </GameShell>
  );
}
