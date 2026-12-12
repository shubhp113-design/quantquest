import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  Loader2,
  Play,
  Puzzle,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Target,
  Trophy,
  Waves,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { writeLocalJSON } from '@/lib/storage';
import { MathContent } from '@/components/MathContent';
import { Badge, Button, MetricTile, PageHeader, Panel } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';
import {
  FIRM_SCORES_KEY,
  FIRM_TRACKS,
  readFirmScores,
  type FirmScoreRecord,
} from '@/pages/FirmTracksPage';
import type { FirmTrackId, FirmTrackMeta, QuizQuestion } from '@/types';

type QuizPhase = 'setup' | 'active' | 'result';

interface AnswerRecord {
  question: QuizQuestion;
  userAnswer: string;
  isCorrect: boolean;
  overridden?: boolean;
}

const TRACK_ICONS: Record<FirmTrackId, LucideIcon> = {
  mako: Waves,
  davinci: Cpu,
  maven: Target,
  susq_qe: Calculator,
  susq_psa: Puzzle,
};

const ACCENT_THEME: Record<
  FirmTrackMeta['accent'],
  {
    text: string;
    iconBox: string;
    bar: string;
    leftBorder: string;
    button: string;
    panelAccent: 'sky' | 'cyan' | 'rose' | 'emerald' | 'amber';
  }
> = {
  sky: {
    text: 'text-sky-400',
    iconBox: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    bar: 'bg-sky-500',
    leftBorder: 'bg-sky-500',
    button: 'bg-sky-600 hover:bg-sky-500 border-sky-500/50 shadow-sky-950/50',
    panelAccent: 'sky',
  },
  cyan: {
    text: 'text-cyan-400',
    iconBox: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400',
    bar: 'bg-cyan-500',
    leftBorder: 'bg-cyan-500',
    button: 'bg-cyan-600 hover:bg-cyan-500 border-cyan-500/50 shadow-cyan-950/50',
    panelAccent: 'cyan',
  },
  rose: {
    text: 'text-rose-400',
    iconBox: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
    bar: 'bg-rose-500',
    leftBorder: 'bg-rose-500',
    button: 'bg-rose-600 hover:bg-rose-500 border-rose-500/50 shadow-rose-950/50',
    panelAccent: 'rose',
  },
  emerald: {
    text: 'text-emerald-400',
    iconBox: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    bar: 'bg-emerald-500',
    leftBorder: 'bg-emerald-500',
    button: 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500/50 shadow-emerald-950/50',
    panelAccent: 'emerald',
  },
  amber: {
    text: 'text-amber-400',
    iconBox: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
    bar: 'bg-amber-500',
    leftBorder: 'bg-amber-500',
    button: 'bg-amber-600 hover:bg-amber-500 border-amber-500/50 shadow-amber-950/50',
    panelAccent: 'amber',
  },
};

async function loadFirmQuestions(firmId: FirmTrackId): Promise<QuizQuestion[]> {
  switch (firmId) {
    case 'davinci':
      return (await import('@/data/quizzes/davinci.json')).default as QuizQuestion[];
    case 'mako':
      return (await import('@/data/quizzes/mako.json')).default as QuizQuestion[];
    case 'maven':
      return (await import('@/data/quizzes/maven.json')).default as QuizQuestion[];
    case 'susq_qe':
      return (await import('@/data/quizzes/susq_qe.json')).default as QuizQuestion[];
    case 'susq_psa':
      return (await import('@/data/quizzes/susq_psa.json')).default as QuizQuestion[];
  }
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function parseNumericValue(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^\$/, '')
    .replace(/%$/, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  if (!cleaned || cleaned.includes(':')) return null;

  // Fraction a/b
  const fracMatch = /^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/.exec(cleaned);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return num / den;
    }
    return null;
  }

  // Plain decimal / integer
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  return null;
}

function evaluateOpenAnswer(userRaw: string, correctRaw: string): boolean {
  const u = userRaw.trim().toLowerCase();
  const c = correctRaw.trim().toLowerCase();
  if (!u) return false;
  if (u === c) return true;

  // Normalize internal spaces and optional leading $/trailing %
  const normU = u.replace(/\s+/g, '').replace(/^\$/, '').replace(/%$/, '');
  const normC = c.replace(/\s+/g, '').replace(/^\$/, '').replace(/%$/, '');
  if (normU === normC) return true;

  // Numeric or fraction equivalence (within tight tolerance)
  const numU = parseNumericValue(u);
  const numC = parseNumericValue(c);
  if (numU !== null && numC !== null) {
    return Math.abs(numU - numC) <= 1e-6;
  }

  return false;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FirmQuizPage() {
  const { firmId } = useParams<{ firmId: string }>();

  const track = useMemo(
    () => FIRM_TRACKS.find((t) => t.id === firmId) ?? null,
    [firmId]
  );

  // Lazy-loaded dataset state
  const [pool, setPool] = useState<QuizQuestion[]>([]);
  const [loadingPool, setLoadingPool] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Setup controls
  const [volume, setVolume] = useState(10);
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [shuffleEnabled, setShuffleEnabled] = useState(true);

  // Session state
  const [phase, setPhase] = useState<QuizPhase>('setup');
  const [round, setRound] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [records, setRecords] = useState<AnswerRecord[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Per-question interaction state
  const [isAnswered, setIsAnswered] = useState(false);
  const [selectedOptionIdx, setSelectedOptionIdx] = useState<number | null>(null);
  const [openInput, setOpenInput] = useState('');
  const [currentIsCorrect, setCurrentIsCorrect] = useState(false);
  const openInputRef = useRef<HTMLInputElement | null>(null);

  // Result state
  const [bestRecord, setBestRecord] = useState<FirmScoreRecord | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const [reviewMode, setReviewMode] = useState<'missed' | 'all'>('missed');
  const savedSessionRef = useRef(false);

  // Load dataset lazily when firmId changes
  const fetchPool = useCallback(async (id: FirmTrackId) => {
    setLoadingPool(true);
    setLoadError(null);
    setPhase('setup');
    setRound([]);
    setRecords([]);
    setCurrentIdx(0);
    setElapsedSeconds(0);
    savedSessionRef.current = false;

    const existingScores = readFirmScores();
    setBestRecord(existingScores[id] ?? null);

    try {
      const data = await loadFirmQuestions(id);
      setPool(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load assessment dataset.');
    } finally {
      setLoadingPool(false);
    }
  }, []);

  useEffect(() => {
    if (!track) {
      setLoadingPool(false);
      return;
    }
    void fetchPool(track.id);
  }, [track, fetchPool]);

  // Live session timer
  useEffect(() => {
    if (phase !== 'active' || !timerEnabled) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, timerEnabled]);

  const currentQuestion = round[currentIdx] ?? null;
  const isMcq = Boolean(currentQuestion?.options && currentQuestion.options.length > 0);

  // Focus text input when a new open-ended question appears
  useEffect(() => {
    if (phase === 'active' && !isMcq && !isAnswered) {
      openInputRef.current?.focus();
    }
  }, [phase, isMcq, isAnswered, currentIdx]);

  const maxVolume = Math.min(50, Math.max(1, pool.length));
  const clampedVolume = Math.min(volume, maxVolume);

  const startQuiz = useCallback(
    (overridePool?: QuizQuestion[]) => {
      const source = overridePool ?? pool;
      if (source.length === 0) return;

      const ordered = shuffleEnabled ? fisherYatesShuffle(source) : [...source];
      const count = Math.min(clampedVolume, ordered.length);
      const selected = ordered.slice(0, count);

      setRound(selected);
      setCurrentIdx(0);
      setRecords([]);
      setElapsedSeconds(0);
      setIsAnswered(false);
      setSelectedOptionIdx(null);
      setOpenInput('');
      setCurrentIsCorrect(false);
      setIsNewBest(false);
      setReviewMode('missed');
      savedSessionRef.current = false;
      setPhase('active');
    },
    [pool, shuffleEnabled, clampedVolume]
  );

  const finishQuiz = useCallback(
    (finalRecords: AnswerRecord[]) => {
      setPhase('result');
      if (!track || savedSessionRef.current || finalRecords.length === 0) return;
      savedSessionRef.current = true;

      const correctCount = finalRecords.filter((r) => r.isCorrect).length;
      const accuracy = Math.round((correctCount / finalRecords.length) * 100);

      const allScores = readFirmScores();
      const prev = allScores[track.id];
      const beatBest = !prev || accuracy > prev.bestAccuracy;
      const updatedRecord: FirmScoreRecord = {
        bestAccuracy: prev ? Math.max(prev.bestAccuracy, accuracy) : accuracy,
        lastAccuracy: accuracy,
        attempts: (prev?.attempts ?? 0) + 1,
        lastPlayedAt: new Date().toISOString(),
        lastCorrect: correctCount,
        lastTotal: finalRecords.length,
      };

      allScores[track.id] = updatedRecord;
      writeLocalJSON(FIRM_SCORES_KEY, allScores);
      setBestRecord(updatedRecord);
      setIsNewBest(beatBest);
    },
    [track]
  );

  const submitMcqAnswer = useCallback(
    (opt: string, idx: number) => {
      if (isAnswered || !currentQuestion) return;
      const isCorrect = opt.trim() === currentQuestion.correct.trim();
      setIsAnswered(true);
      setSelectedOptionIdx(idx);
      setCurrentIsCorrect(isCorrect);
      setRecords((prev) => [
        ...prev,
        { question: currentQuestion, userAnswer: opt, isCorrect },
      ]);
    },
    [isAnswered, currentQuestion]
  );

  const submitOpenAnswer = useCallback(
    (skipped = false) => {
      if (isAnswered || !currentQuestion) return;
      const submitted = skipped ? '(Skipped)' : openInput.trim();
      const isCorrect = skipped ? false : evaluateOpenAnswer(submitted, currentQuestion.correct);
      setIsAnswered(true);
      setCurrentIsCorrect(isCorrect);
      setRecords((prev) => [
        ...prev,
        {
          question: currentQuestion,
          userAnswer: submitted || '(Blank)',
          isCorrect,
        },
      ]);
    },
    [isAnswered, currentQuestion, openInput]
  );

  const overrideAsCorrect = useCallback(() => {
    if (!isAnswered || currentIsCorrect) return;
    setCurrentIsCorrect(true);
    setRecords((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, isCorrect: true, overridden: true };
      return copy;
    });
  }, [isAnswered, currentIsCorrect]);

  const handleNextQuestion = useCallback(() => {
    if (!isAnswered) return;
    if (currentIdx + 1 < round.length) {
      setCurrentIdx((i) => i + 1);
      setIsAnswered(false);
      setSelectedOptionIdx(null);
      setOpenInput('');
      setCurrentIsCorrect(false);
    } else {
      finishQuiz(records);
    }
  }, [isAnswered, currentIdx, round.length, finishQuiz, records]);

  // Keyboard shortcuts during active quiz
  useEffect(() => {
    if (phase !== 'active' || !currentQuestion) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target?.tagName?.toLowerCase() === 'input';

      if (e.key === 'Enter') {
        if (isAnswered) {
          e.preventDefault();
          handleNextQuestion();
        } else if (!isMcq && isTyping) {
          e.preventDefault();
          submitOpenAnswer(false);
        }
        return;
      }

      if (isMcq && !isAnswered && !isTyping && currentQuestion.options) {
        const key = e.key.toLowerCase();
        let chosenIdx = -1;
        if (key >= '1' && key <= '9') {
          chosenIdx = Number(key) - 1;
        } else if (key >= 'a' && key <= 'f') {
          chosenIdx = key.charCodeAt(0) - 97;
        }
        if (chosenIdx >= 0 && chosenIdx < currentQuestion.options.length) {
          e.preventDefault();
          submitMcqAnswer(currentQuestion.options[chosenIdx], chosenIdx);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, currentQuestion, isAnswered, isMcq, handleNextQuestion, submitOpenAnswer, submitMcqAnswer]);

  // Invalid firmId guard
  if (!track) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <Panel accent="rose" className="text-center py-10">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-slate-100 mb-2">Assessment Track Not Found</h1>
          <p className="text-xs text-slate-400 mb-6">
            The track identifier <code className="font-mono text-rose-300">{firmId}</code> does not match any active company track.
          </p>
          <Link to="/tracks">
            <Button variant="primary">
              <ArrowLeft className="w-4 h-4" />
              Return to Company Tracks
            </Button>
          </Link>
        </Panel>
      </div>
    );
  }

  const theme = ACCENT_THEME[track.accent];
  const Icon = TRACK_ICONS[track.id];
  const liveScore = records.filter((r) => r.isCorrect).length;
  const missedRecords = records.filter((r) => !r.isCorrect);
  const displayedReviewRecords = reviewMode === 'missed' ? missedRecords : records;
  const finalAccuracy =
    records.length > 0 ? Math.round((liveScore / records.length) * 100) : 0;

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        title={track.name.toUpperCase()}
        accentColor={theme.text}
        subtitle={`${track.focus} • ${track.format === 'mcq' ? 'Multiple Choice Assessment' : 'Open Response Assessment'}`}
        badge={track.format === 'mcq' ? 'MCQ' : 'OPEN RESPONSE'}
        badgeTone={track.format === 'mcq' ? 'sky' : 'emerald'}
        backTo="/tracks"
        backLabel="Company Tracks"
        actions={
          phase === 'active' ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPhase('setup')}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Abort to Setup
            </Button>
          ) : undefined
        }
      />

      {/* Loading Lazy Chunk */}
      {loadingPool && (
        <Panel accent={theme.panelAccent} className="py-20 flex flex-col items-center justify-center gap-4">
          <Loader2 className={cn('w-8 h-8 animate-spin', theme.text)} />
          <div className="text-center">
            <div className="text-xs font-mono font-bold uppercase tracking-[0.16em] text-slate-200">
              Loading {track.name} Dataset
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1">
              Streaming {track.questionCount.toLocaleString()} problems...
            </div>
          </div>
        </Panel>
      )}

      {/* Load Error */}
      {!loadingPool && loadError && (
        <Panel accent="rose" className="text-center py-12">
          <AlertCircle className="w-9 h-9 text-rose-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-100 mb-1">Dataset Load Failed</h2>
          <p className="text-xs font-mono text-rose-300/90 mb-5">{loadError}</p>
          <Button type="button" variant="primary" onClick={() => void fetchPool(track.id)}>
            <RotateCcw className="w-4 h-4" />
            Retry Load
          </Button>
        </Panel>
      )}

      {/* PHASE 1: SETUP SCREEN */}
      {!loadingPool && !loadError && phase === 'setup' && (
        <Panel accent={theme.panelAccent} className="p-6 sm:p-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-7 border-b border-slate-800/80">
            <div className="flex items-center gap-4">
              <div
                className={cn(
                  'w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0',
                  theme.iconBox
                )}
              >
                <Icon className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-slate-50 tracking-tight">
                  Initialize Assessment
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure session length, timing, and sampling order from{' '}
                  <span className="font-mono text-slate-200">{pool.length.toLocaleString()}</span>{' '}
                  loaded problems.
                </p>
              </div>
            </div>

            {bestRecord && (
              <div className="rounded-xl bg-[#070b13] border border-slate-800 px-4 py-2.5 flex items-center gap-3 shrink-0">
                <Trophy className="w-4 h-4 text-amber-400" />
                <div>
                  <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-slate-500">
                    Personal Best
                  </div>
                  <div className={cn('font-mono text-base font-bold', theme.text)}>
                    {bestRecord.bestAccuracy}%{' '}
                    <span className="text-[10px] font-normal text-slate-500">
                      ({bestRecord.attempts} {bestRecord.attempts === 1 ? 'run' : 'runs'})
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Volume Slider */}
          <div className="mb-8">
            <div className="flex items-end justify-between mb-3">
              <div>
                <label
                  htmlFor="quiz-volume-slider"
                  className="text-xs font-mono font-bold uppercase tracking-[0.15em] text-slate-400"
                >
                  Question Volume
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Select between 1 and {maxVolume} problems for this run
                </p>
              </div>
              <span className={cn('font-mono text-4xl font-black tabular-nums', theme.text)}>
                {clampedVolume}
              </span>
            </div>

            <input
              id="quiz-volume-slider"
              type="range"
              min={1}
              max={maxVolume}
              value={clampedVolume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="terminal-range w-full mb-3"
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 20, 35, 50]
                  .filter((n) => n <= maxVolume)
                  .map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setVolume(preset)}
                      className={cn(
                        'px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold border transition-colors cursor-pointer',
                        clampedVolume === preset
                          ? 'bg-slate-800 border-slate-500 text-slate-100'
                          : 'bg-[#070b13] border-slate-800 text-slate-500 hover:text-slate-300'
                      )}
                    >
                      {preset} Qs
                    </button>
                  ))}
              </div>
              <span className="font-mono text-[10px] uppercase text-slate-600">
                Max {maxVolume}
              </span>
            </div>
          </div>

          {/* Option Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
            <button
              type="button"
              onClick={() => setTimerEnabled((t) => !t)}
              className={cn(
                'rounded-xl border p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer',
                timerEnabled
                  ? 'bg-sky-500/10 border-sky-500/40'
                  : 'bg-[#070b13] border-slate-800 hover:border-slate-700'
              )}
            >
              <div className="flex items-center gap-3">
                <Clock
                  className={cn('w-4 h-4', timerEnabled ? 'text-sky-400' : 'text-slate-500')}
                />
                <div>
                  <div className="text-xs font-bold text-slate-200">Session Timer</div>
                  <div className="text-[11px] text-slate-500">
                    Track elapsed time &amp; avg pace
                  </div>
                </div>
              </div>
              <Badge tone={timerEnabled ? 'sky' : 'neutral'}>
                {timerEnabled ? 'ON' : 'OFF'}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setShuffleEnabled((s) => !s)}
              className={cn(
                'rounded-xl border p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer',
                shuffleEnabled
                  ? 'bg-violet-500/10 border-violet-500/40'
                  : 'bg-[#070b13] border-slate-800 hover:border-slate-700'
              )}
            >
              <div className="flex items-center gap-3">
                <Shuffle
                  className={cn(
                    'w-4 h-4',
                    shuffleEnabled ? 'text-violet-400' : 'text-slate-500'
                  )}
                />
                <div>
                  <div className="text-xs font-bold text-slate-200">Shuffle Pool</div>
                  <div className="text-[11px] text-slate-500">
                    Randomize question selection
                  </div>
                </div>
              </div>
              <Badge tone={shuffleEnabled ? 'violet' : 'neutral'}>
                {shuffleEnabled ? 'ON' : 'OFF'}
              </Badge>
            </button>
          </div>

          <Button
            type="button"
            size="lg"
            onClick={() => startQuiz()}
            className={cn('w-full py-3.5 uppercase tracking-[0.16em] text-xs', theme.button)}
          >
            <Play className="w-4 h-4" />
            Begin Sequence ({clampedVolume} {clampedVolume === 1 ? 'Question' : 'Questions'})
          </Button>
        </Panel>
      )}

      {/* PHASE 2: ACTIVE QUIZ SCREEN */}
      {!loadingPool && !loadError && phase === 'active' && currentQuestion && (
        <div className="space-y-5">
          {/* Progress HUD */}
          <div className="rounded-xl bg-[#0c121e] border border-slate-800/90 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono mb-2.5">
              <span className="font-bold uppercase tracking-[0.14em] text-slate-300">
                Question {currentIdx + 1}{' '}
                <span className="text-slate-500">of {round.length}</span>
              </span>

              <div className="flex items-center gap-4">
                {timerEnabled && (
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    {formatDuration(elapsedSeconds)}
                  </span>
                )}
                <span className={cn('font-bold', theme.text)}>
                  Score: {liveScore}
                  <span className="text-slate-500 font-normal">/{records.length}</span>
                </span>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={cn('h-full transition-all duration-300', theme.bar)}
                style={{
                  width: `${((currentIdx + (isAnswered ? 1 : 0)) / round.length) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Question Card */}
          <Panel className="relative overflow-hidden p-6 sm:p-8">
            <div className={cn('absolute top-0 left-0 w-1 h-full', theme.leftBorder)} />

            <div className="flex items-center justify-between mb-4">
              <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
                Problem #{currentQuestion.id + 1}
              </span>
              {isMcq ? (
                <span className="text-[10px] font-mono text-slate-600 hidden sm:inline">
                  Press A–{String.fromCharCode(64 + (currentQuestion.options?.length ?? 4))} to answer
                </span>
              ) : (
                <span className="text-[10px] font-mono text-slate-600 hidden sm:inline">
                  Press Enter to submit
                </span>
              )}
            </div>

            <MathContent
              content={currentQuestion.question}
              className="text-base sm:text-lg leading-relaxed text-slate-100 mb-7"
            />

            {/* MCQ Options */}
            {isMcq && currentQuestion.options ? (
              <div className="grid grid-cols-1 gap-2.5">
                {currentQuestion.options.map((opt, idx) => {
                  const isCorrectOption = opt.trim() === currentQuestion.correct.trim();
                  const isSelected = selectedOptionIdx === idx;

                  let cardClass =
                    'bg-[#090f1a] border-slate-800/90 text-slate-200 hover:border-slate-600 hover:bg-[#111a2b]';
                  let letterClass = 'bg-slate-800/90 text-slate-400 border-slate-700';

                  if (isAnswered) {
                    if (isCorrectOption) {
                      cardClass =
                        'bg-emerald-500/12 border-emerald-500/70 text-emerald-100';
                      letterClass =
                        'bg-emerald-500 text-slate-950 border-emerald-400';
                    } else if (isSelected) {
                      cardClass = 'bg-rose-500/12 border-rose-500/70 text-rose-100';
                      letterClass = 'bg-rose-500 text-white border-rose-400';
                    } else {
                      cardClass = 'bg-[#090f1a]/60 border-slate-800/60 text-slate-500 opacity-65';
                    }
                  }

                  return (
                    <button
                      key={`${currentIdx}-${idx}`}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => submitMcqAnswer(opt, idx)}
                      className={cn(
                        'w-full text-left p-4 rounded-xl border transition-all flex items-center gap-4',
                        !isAnswered && 'cursor-pointer active:scale-[0.995]',
                        isAnswered && 'cursor-default',
                        cardClass
                      )}
                    >
                      <span
                        className={cn(
                          'w-8 h-8 rounded-lg border flex items-center justify-center font-mono text-xs font-bold shrink-0 transition-colors',
                          letterClass
                        )}
                      >
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <div className="flex-1 text-sm sm:text-base overflow-x-auto">
                        <MathContent content={opt} inline />
                      </div>
                      {isAnswered && isCorrectOption && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      {isAnswered && isSelected && !isCorrectOption && (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Open-Ended Response Input */
              !isAnswered && (
                <div className="space-y-3">
                  <input
                    ref={openInputRef}
                    type="text"
                    value={openInput}
                    onChange={(e) => setOpenInput(e.target.value)}
                    placeholder="Enter your answer (e.g., 9/2, 45, 0.5)..."
                    autoComplete="off"
                    className="w-full rounded-xl bg-[#070b13] border border-slate-700/90 px-4 py-3.5 font-mono text-base text-slate-100 placeholder-slate-600 focus:outline-none focus:border-sky-500 transition-colors"
                  />
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => submitOpenAnswer(false)}
                      disabled={!openInput.trim()}
                      className={cn(
                        'flex-1 uppercase tracking-[0.14em] text-xs',
                        theme.button
                      )}
                    >
                      Submit Answer
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      onClick={() => submitOpenAnswer(true)}
                      className="sm:w-44 uppercase tracking-[0.12em] text-xs"
                    >
                      <Eye className="w-4 h-4" />
                      Reveal
                    </Button>
                  </div>
                </div>
              )
            )}
          </Panel>

          {/* Feedback & Worked Solution */}
          {isAnswered && (
            <div className="space-y-4">
              <Panel
                accent={currentIsCorrect ? 'emerald' : 'rose'}
                className="bg-[#090f1a]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    {currentIsCorrect ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-rose-400" />
                    )}
                    <h3
                      className={cn(
                        'text-xs font-mono font-bold uppercase tracking-[0.16em]',
                        currentIsCorrect ? 'text-emerald-400' : 'text-rose-400'
                      )}
                    >
                      {currentIsCorrect ? 'Correct Analysis' : 'Incorrect Analysis'}
                    </h3>
                  </div>

                  {!isMcq && !currentIsCorrect && (
                    <button
                      type="button"
                      onClick={overrideAsCorrect}
                      className="text-[11px] font-mono text-amber-400 hover:text-amber-300 underline underline-offset-4 cursor-pointer"
                    >
                      Equivalent format? Mark Correct
                    </button>
                  )}
                </div>

                {!isMcq && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                    <div className="rounded-lg bg-[#0c121e] border border-slate-800 px-3.5 py-2.5">
                      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">
                        Your Answer
                      </div>
                      <div
                        className={cn(
                          'font-mono text-sm font-bold mt-1',
                          currentIsCorrect ? 'text-emerald-400' : 'text-rose-400'
                        )}
                      >
                        {records[records.length - 1]?.userAnswer ?? '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0c121e] border border-slate-800 px-3.5 py-2.5">
                      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">
                        Reference Answer
                      </div>
                      <div className="font-mono text-sm font-bold text-emerald-400 mt-1">
                        <MathContent content={currentQuestion.correct} inline />
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-800/80">
                  <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-slate-500 mb-2">
                    Worked Explanation
                  </div>
                  <MathContent
                    content={currentQuestion.explanation || 'No detailed analysis provided.'}
                    className="text-sm leading-relaxed text-slate-300"
                  />
                </div>
              </Panel>

              <Button
                type="button"
                size="lg"
                onClick={handleNextQuestion}
                className={cn('w-full py-3.5 uppercase tracking-[0.16em] text-xs', theme.button)}
              >
                {currentIdx + 1 < round.length ? (
                  <>
                    Next Question ({currentIdx + 2}/{round.length})
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    Complete &amp; View Results
                    <Trophy className="w-4 h-4" />
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* PHASE 3: RESULT SCREEN */}
      {!loadingPool && !loadError && phase === 'result' && (
        <div className="space-y-6">
          <Panel accent={theme.panelAccent} className="p-6 sm:p-10 text-center">
            <div className="flex justify-center mb-4">
              {isNewBest && (
                <Badge tone="amber" className="px-3 py-1">
                  <Trophy className="w-3 h-3" />
                  New Personal Best
                </Badge>
              )}
            </div>

            <div
              className={cn(
                'font-mono text-6xl sm:text-7xl font-black tracking-tight tabular-nums mb-2',
                theme.text
              )}
            >
              {finalAccuracy}%
            </div>
            <div className="text-xs font-mono font-bold uppercase tracking-[0.2em] text-slate-500 mb-8">
              Session Accuracy — {track.name}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left mb-8">
              <MetricTile
                label="Score"
                value={`${liveScore}/${records.length}`}
                tone="emerald"
              />
              <MetricTile
                label="Missed"
                value={missedRecords.length}
                tone={missedRecords.length > 0 ? 'rose' : 'emerald'}
              />
              <MetricTile
                label="Best Local"
                value={`${bestRecord?.bestAccuracy ?? finalAccuracy}%`}
                tone="amber"
              />
              <MetricTile
                label={timerEnabled ? 'Elapsed' : 'Format'}
                value={
                  timerEnabled
                    ? formatDuration(elapsedSeconds)
                    : track.format === 'mcq'
                      ? 'MCQ'
                      : 'OPEN'
                }
                sublabel={
                  timerEnabled && records.length > 0
                    ? `${Math.round(elapsedSeconds / records.length)}s/Q`
                    : undefined
                }
                tone="sky"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button
                type="button"
                size="lg"
                onClick={() => startQuiz()}
                className={cn('sm:min-w-[180px] uppercase tracking-[0.14em] text-xs', theme.button)}
              >
                <RotateCcw className="w-4 h-4" />
                Retry ({clampedVolume} Qs)
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => setPhase('setup')}
                className="uppercase tracking-[0.14em] text-xs"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Change Setup
              </Button>
              <Link to="/tracks">
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="w-full sm:w-auto uppercase tracking-[0.14em] text-xs border border-slate-800"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to Tracks
                </Button>
              </Link>
            </div>
          </Panel>

          {/* Post-Mortem Review */}
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-800/80">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-slate-100">
                  Post-Session Review
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Inspect missed questions and worked derivations
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-[#070b13] border border-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setReviewMode('missed')}
                  className={cn(
                    'px-3 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer',
                    reviewMode === 'missed'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Missed ({missedRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewMode('all')}
                  className={cn(
                    'px-3 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer',
                    reviewMode === 'all'
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  All ({records.length})
                </button>
              </div>
            </div>

            {displayedReviewRecords.length === 0 ? (
              <div className="py-10 text-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-emerald-300">
                  Clean Sweep — Zero Missed Questions
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Switch to &ldquo;All&rdquo; above if you want to review every worked solution.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {displayedReviewRecords.map((rec, idx) => (
                  <div
                    key={`${rec.question.id}-${idx}`}
                    className={cn(
                      'rounded-xl bg-[#090f1a] border p-5 space-y-4',
                      rec.isCorrect ? 'border-emerald-500/25' : 'border-rose-500/30'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-slate-500">
                        Problem #{rec.question.id + 1}
                      </span>
                      <Badge tone={rec.isCorrect ? 'emerald' : 'rose'}>
                        {rec.isCorrect
                          ? rec.overridden
                            ? 'Marked Correct'
                            : 'Correct'
                          : 'Missed'}
                      </Badge>
                    </div>

                    <MathContent
                      content={rec.question.question}
                      className="text-sm text-slate-200 leading-relaxed"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-lg bg-[#0c121e] border border-slate-800 px-3 py-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 block mb-0.5">
                          Your Answer
                        </span>
                        <span
                          className={cn(
                            'font-mono font-semibold',
                            rec.isCorrect ? 'text-emerald-400' : 'text-rose-400'
                          )}
                        >
                          <MathContent content={rec.userAnswer} inline />
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#0c121e] border border-slate-800 px-3 py-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 block mb-0.5">
                          Correct Answer
                        </span>
                        <span className="font-mono font-semibold text-emerald-400">
                          <MathContent content={rec.question.correct} inline />
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-800/80">
                      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500 mb-1.5">
                        Explanation
                      </div>
                      <MathContent
                        content={rec.question.explanation || 'No detailed analysis provided.'}
                        className="text-xs leading-relaxed text-slate-400"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
