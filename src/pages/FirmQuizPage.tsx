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
    panelAccent: 'sky' | 'violet' | 'rose' | 'emerald' | 'amber';
  }
> = {
  sky: {
    text: 'text-[var(--tone-sky)]',
    iconBox:
      'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]',
    bar: 'bg-[var(--tone-sky)]',
    leftBorder: 'bg-[var(--tone-sky)]',
    panelAccent: 'sky',
  },
  cyan: {
    text: 'text-[var(--tone-violet)]',
    iconBox:
      'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] text-[var(--tone-violet)]',
    bar: 'bg-[var(--tone-violet)]',
    leftBorder: 'bg-[var(--tone-violet)]',
    panelAccent: 'violet',
  },
  rose: {
    text: 'text-[var(--tone-rose)]',
    iconBox:
      'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]',
    bar: 'bg-[var(--tone-rose)]',
    leftBorder: 'bg-[var(--tone-rose)]',
    panelAccent: 'rose',
  },
  emerald: {
    text: 'text-[var(--tone-emerald)]',
    iconBox:
      'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]',
    bar: 'bg-[var(--tone-emerald)]',
    leftBorder: 'bg-[var(--tone-emerald)]',
    panelAccent: 'emerald',
  },
  amber: {
    text: 'text-[var(--tone-amber)]',
    iconBox:
      'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]',
    bar: 'bg-[var(--tone-amber)]',
    leftBorder: 'bg-[var(--tone-amber)]',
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
          <AlertCircle className="w-10 h-10 text-[var(--tone-rose)] mx-auto mb-4" />
          <h1 className="font-editorial text-2xl font-medium text-[var(--text-primary)] mb-2">
            Assessment track not found
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mb-6">
            The track identifier <code className="font-mono text-[var(--tone-rose)]">{firmId}</code>{' '}
            does not match any active company track.
          </p>
          <Link to="/tracks">
            <Button variant="primary" size="lg">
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
        title={track.name}
        accentColor={theme.text}
        subtitle={`${track.focus} · ${track.format === 'mcq' ? 'Multiple choice assessment' : 'Open response assessment'}`}
        badge={track.format === 'mcq' ? 'MCQ' : 'Open response'}
        badgeTone={track.format === 'mcq' ? 'sky' : 'emerald'}
        backTo="/tracks"
        backLabel="Company Tracks"
        actions={
          phase === 'active' ? (
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setPhase('setup')}
              className="min-h-[44px]"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Change setup
            </Button>
          ) : undefined
        }
      />

      {/* Loading Lazy Chunk */}
      {loadingPool && (
        <Panel accent={theme.panelAccent} className="py-20 flex flex-col items-center justify-center gap-4">
          <Loader2 className={cn('w-8 h-8 animate-spin', theme.text)} />
          <div className="text-center">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Loading {track.name} dataset
            </div>
            <div className="text-xs font-mono text-[var(--text-muted)] mt-1">
              Preparing {track.questionCount.toLocaleString()} problems...
            </div>
          </div>
        </Panel>
      )}

      {/* Load Error */}
      {!loadingPool && loadError && (
        <Panel accent="rose" className="text-center py-12">
          <AlertCircle className="w-9 h-9 text-[var(--tone-rose)] mx-auto mb-3" />
          <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)] mb-1">
            Dataset load failed
          </h2>
          <p className="text-xs font-mono text-[var(--tone-rose)] mb-5">{loadError}</p>
          <Button type="button" variant="primary" size="lg" onClick={() => void fetchPool(track.id)}>
            <RotateCcw className="w-4 h-4" />
            Retry load
          </Button>
        </Panel>
      )}

      {/* PHASE 1: SETUP SCREEN */}
      {!loadingPool && !loadError && phase === 'setup' && (
        <Panel accent={theme.panelAccent} className="p-5 sm:p-8 lg:p-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-7 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-4">
              <div
                className={cn(
                  'w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border flex items-center justify-center shrink-0',
                  theme.iconBox
                )}
              >
                <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <div>
                <h2 className="font-editorial text-xl sm:text-2xl font-medium text-[var(--text-primary)] tracking-tight">
                  Configure assessment
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                  Choose length, timer, and order from{' '}
                  <span className="font-mono font-medium text-[var(--text-primary)]">
                    {pool.length.toLocaleString()}
                  </span>{' '}
                  problems.
                </p>
              </div>
            </div>

            {bestRecord && (
              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-2.5 flex items-center gap-3 shrink-0 self-start sm:self-center">
                <Trophy className="w-4 h-4 text-[var(--tone-amber)]" />
                <div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    Personal best
                  </div>
                  <div className={cn('font-mono text-base font-semibold', theme.text)}>
                    {bestRecord.bestAccuracy}%{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">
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
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  Question count
                </label>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Select between 1 and {maxVolume} problems for this round
                </p>
              </div>
              <span className={cn('font-mono text-3xl sm:text-4xl font-bold tabular-nums', theme.text)}>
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
              className="terminal-range w-full mb-4"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {[5, 10, 20, 35, 50]
                  .filter((n) => n <= maxVolume)
                  .map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setVolume(preset)}
                      className={cn(
                        'min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-xs font-medium border transition-all cursor-pointer',
                        clampedVolume === preset
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                      )}
                    >
                      {preset} Qs
                    </button>
                  ))}
              </div>
              <span className="font-mono text-xs text-[var(--text-muted)]">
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
                'min-h-[56px] rounded-xl border p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer',
                timerEnabled
                  ? 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)]'
                  : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              )}
            >
              <div className="flex items-center gap-3">
                <Clock
                  className={cn(
                    'w-4 h-4 shrink-0',
                    timerEnabled ? 'text-[var(--tone-sky)]' : 'text-[var(--text-muted)]'
                  )}
                />
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">Session timer</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Track elapsed time &amp; pace
                  </div>
                </div>
              </div>
              <Badge tone={timerEnabled ? 'sky' : 'neutral'}>
                {timerEnabled ? 'On' : 'Off'}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => setShuffleEnabled((s) => !s)}
              className={cn(
                'min-h-[56px] rounded-xl border p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer',
                shuffleEnabled
                  ? 'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)]'
                  : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              )}
            >
              <div className="flex items-center gap-3">
                <Shuffle
                  className={cn(
                    'w-4 h-4 shrink-0',
                    shuffleEnabled ? 'text-[var(--tone-violet)]' : 'text-[var(--text-muted)]'
                  )}
                />
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">Shuffle pool</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Randomize question selection
                  </div>
                </div>
              </div>
              <Badge tone={shuffleEnabled ? 'violet' : 'neutral'}>
                {shuffleEnabled ? 'On' : 'Off'}
              </Badge>
            </button>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            onClick={() => startQuiz()}
            className="w-full min-h-[48px] text-sm"
          >
            <Play className="w-4 h-4 fill-current" />
            Start quiz ({clampedVolume} {clampedVolume === 1 ? 'question' : 'questions'})
          </Button>
        </Panel>
      )}

      {/* PHASE 2: ACTIVE QUIZ SCREEN */}
      {!loadingPool && !loadError && phase === 'active' && currentQuestion && (
        <div className="space-y-5">
          {/* Progress HUD */}
          <div className="rounded-2xl glass-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono mb-2.5">
              <span className="font-semibold text-[var(--text-primary)]">
                Question {currentIdx + 1}{' '}
                <span className="text-[var(--text-muted)] font-normal">of {round.length}</span>
              </span>

              <div className="flex items-center gap-4">
                {timerEnabled && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    {formatDuration(elapsedSeconds)}
                  </span>
                )}
                <span className={cn('font-semibold', theme.text)}>
                  Score: {liveScore}
                  <span className="text-[var(--text-muted)] font-normal">/{records.length}</span>
                </span>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[var(--bg-inset)] overflow-hidden">
              <div
                className={cn('h-full transition-all duration-300 rounded-full', theme.bar)}
                style={{
                  width: `${((currentIdx + (isAnswered ? 1 : 0)) / round.length) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Question Card */}
          <Panel className="relative overflow-hidden p-5 sm:p-8">
            <div className={cn('absolute top-0 left-0 w-1 h-full', theme.leftBorder)} />

            <div className="flex items-center justify-between gap-2 mb-4">
              <span className="text-xs font-mono text-[var(--text-muted)]">
                Problem #{currentQuestion.id + 1}
              </span>
              {isMcq ? (
                <span className="text-xs font-mono text-[var(--text-muted)] hidden sm:inline">
                  Press A–{String.fromCharCode(64 + (currentQuestion.options?.length ?? 4))} to answer
                </span>
              ) : (
                <span className="text-xs font-mono text-[var(--text-muted)] hidden sm:inline">
                  Press Enter to submit
                </span>
              )}
            </div>

            <div className="overflow-x-auto mb-6 sm:mb-7">
              <MathContent
                content={currentQuestion.question}
                className="text-base sm:text-lg leading-relaxed text-[var(--text-primary)]"
              />
            </div>

            {/* MCQ Options */}
            {isMcq && currentQuestion.options ? (
              <div className="grid grid-cols-1 gap-2.5">
                {currentQuestion.options.map((opt, idx) => {
                  const isCorrectOption = opt.trim() === currentQuestion.correct.trim();
                  const isSelected = selectedOptionIdx === idx;

                  let cardClass =
                    'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]';
                  let letterClass =
                    'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]';

                  if (isAnswered) {
                    if (isCorrectOption) {
                      cardClass =
                        'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--text-primary)]';
                      letterClass =
                        'bg-[var(--tone-emerald)] text-[var(--bg-canvas)] border-transparent';
                    } else if (isSelected) {
                      cardClass =
                        'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--text-primary)]';
                      letterClass =
                        'bg-[var(--tone-rose)] text-[var(--bg-canvas)] border-transparent';
                    } else {
                      cardClass =
                        'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-60';
                    }
                  }

                  return (
                    <button
                      key={`${currentIdx}-${idx}`}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => submitMcqAnswer(opt, idx)}
                      className={cn(
                        'w-full min-h-[52px] text-left p-3.5 sm:p-4 rounded-xl border transition-all flex items-center gap-3.5 sm:gap-4',
                        !isAnswered && 'cursor-pointer active:scale-[0.995]',
                        isAnswered && 'cursor-default',
                        cardClass
                      )}
                    >
                      <span
                        className={cn(
                          'w-8 h-8 rounded-lg border flex items-center justify-center font-mono text-xs font-semibold shrink-0 transition-colors',
                          letterClass
                        )}
                      >
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <div className="flex-1 min-w-0 text-sm sm:text-base overflow-x-auto">
                        <MathContent content={opt} inline />
                      </div>
                      {isAnswered && isCorrectOption && (
                        <CheckCircle2 className="w-4 h-4 text-[var(--tone-emerald)] shrink-0" />
                      )}
                      {isAnswered && isSelected && !isCorrectOption && (
                        <XCircle className="w-4 h-4 text-[var(--tone-rose)] shrink-0" />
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
                    className="glass-input w-full rounded-xl px-4 py-3.5 min-h-[48px] font-mono text-base sm:text-sm"
                  />
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      onClick={() => submitOpenAnswer(false)}
                      disabled={!openInput.trim()}
                      className="flex-1 min-h-[48px]"
                    >
                      Submit answer
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      onClick={() => submitOpenAnswer(true)}
                      className="sm:w-44 min-h-[48px]"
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
              <Panel accent={currentIsCorrect ? 'emerald' : 'rose'}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    {currentIsCorrect ? (
                      <CheckCircle2 className="w-5 h-5 text-[var(--tone-emerald)]" />
                    ) : (
                      <XCircle className="w-5 h-5 text-[var(--tone-rose)]" />
                    )}
                    <h3
                      className={cn(
                        'text-sm font-semibold',
                        currentIsCorrect
                          ? 'text-[var(--tone-emerald)]'
                          : 'text-[var(--tone-rose)]'
                      )}
                    >
                      {currentIsCorrect ? 'Correct' : 'Incorrect'}
                    </h3>
                  </div>

                  {!isMcq && !currentIsCorrect && (
                    <button
                      type="button"
                      onClick={overrideAsCorrect}
                      className="min-h-[44px] px-2 text-xs font-medium text-[var(--tone-amber)] hover:opacity-80 underline underline-offset-4 cursor-pointer"
                    >
                      Equivalent format? Mark correct
                    </button>
                  )}
                </div>

                {!isMcq && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                    <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3.5 py-2.5">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">
                        Your answer
                      </div>
                      <div
                        className={cn(
                          'font-mono text-sm font-semibold mt-1 break-words',
                          currentIsCorrect
                            ? 'text-[var(--tone-emerald)]'
                            : 'text-[var(--tone-rose)]'
                        )}
                      >
                        {records[records.length - 1]?.userAnswer ?? '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3.5 py-2.5">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">
                        Reference answer
                      </div>
                      <div className="font-mono text-sm font-semibold text-[var(--tone-emerald)] mt-1 overflow-x-auto">
                        <MathContent content={currentQuestion.correct} inline />
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-[var(--border-subtle)]">
                  <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
                    Worked explanation
                  </div>
                  <div className="overflow-x-auto">
                    <MathContent
                      content={currentQuestion.explanation || 'No detailed analysis provided.'}
                      className="text-sm leading-relaxed text-[var(--text-secondary)]"
                    />
                  </div>
                </div>
              </Panel>

              <Button
                type="button"
                variant="primary"
                size="lg"
                onClick={handleNextQuestion}
                className="w-full min-h-[48px]"
              >
                {currentIdx + 1 < round.length ? (
                  <>
                    Next question ({currentIdx + 2}/{round.length})
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    Complete &amp; view results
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
            {isNewBest && (
              <div className="flex justify-center mb-4">
                <Badge tone="amber" className="px-3 py-1">
                  <Trophy className="w-3 h-3" />
                  New personal best
                </Badge>
              </div>
            )}

            <div
              className={cn(
                'font-mono text-5xl sm:text-7xl font-bold tracking-tight tabular-nums mb-2',
                theme.text
              )}
            >
              {finalAccuracy}%
            </div>
            <div className="text-xs sm:text-sm font-medium text-[var(--text-muted)] mb-8">
              Session accuracy — {track.name}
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
                label="Best local"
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
                      : 'Open'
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
                variant="primary"
                size="lg"
                onClick={() => startQuiz()}
                className="sm:min-w-[180px] min-h-[48px]"
              >
                <RotateCcw className="w-4 h-4" />
                Retry ({clampedVolume} Qs)
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => setPhase('setup')}
                className="min-h-[48px]"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Change setup
              </Button>
              <Link to="/tracks" className="w-full sm:w-auto">
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] border border-[var(--border-subtle)]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to tracks
                </Button>
              </Link>
            </div>
          </Panel>

          {/* Post-Session Review */}
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--border-subtle)]">
              <div>
                <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                  Post-session review
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Inspect missed questions and worked derivations
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-1">
                <button
                  type="button"
                  onClick={() => setReviewMode('missed')}
                  className={cn(
                    'min-h-[44px] px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    reviewMode === 'missed'
                      ? 'bg-[var(--tone-rose-soft)] text-[var(--tone-rose)] border border-[var(--tone-rose-border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  Missed ({missedRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewMode('all')}
                  className={cn(
                    'min-h-[44px] px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    reviewMode === 'all'
                      ? 'bg-[var(--tone-sky-soft)] text-[var(--tone-sky)] border border-[var(--tone-sky-border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  )}
                >
                  All ({records.length})
                </button>
              </div>
            </div>

            {displayedReviewRecords.length === 0 ? (
              <div className="py-10 text-center">
                <CheckCircle2 className="w-8 h-8 text-[var(--tone-emerald)] mx-auto mb-2" />
                <p className="text-sm font-medium text-[var(--tone-emerald)]">
                  Clean sweep — zero missed questions
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Switch to &ldquo;All&rdquo; above if you want to review every worked solution.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {displayedReviewRecords.map((rec, idx) => (
                  <div
                    key={`${rec.question.id}-${idx}`}
                    className={cn(
                      'rounded-2xl bg-[var(--bg-inset)] border p-4 sm:p-5 space-y-4',
                      rec.isCorrect
                        ? 'border-[var(--tone-emerald-border)]'
                        : 'border-[var(--tone-rose-border)]'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        Problem #{rec.question.id + 1}
                      </span>
                      <Badge tone={rec.isCorrect ? 'emerald' : 'rose'}>
                        {rec.isCorrect
                          ? rec.overridden
                            ? 'Marked correct'
                            : 'Correct'
                          : 'Missed'}
                      </Badge>
                    </div>

                    <div className="overflow-x-auto">
                      <MathContent
                        content={rec.question.question}
                        className="text-sm text-[var(--text-primary)] leading-relaxed"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3.5 py-2.5">
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-0.5">
                          Your answer
                        </span>
                        <span
                          className={cn(
                            'font-mono font-semibold break-words',
                            rec.isCorrect
                              ? 'text-[var(--tone-emerald)]'
                              : 'text-[var(--tone-rose)]'
                          )}
                        >
                          <MathContent content={rec.userAnswer} inline />
                        </span>
                      </div>
                      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3.5 py-2.5">
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-0.5">
                          Correct answer
                        </span>
                        <span className="font-mono font-semibold text-[var(--tone-emerald)] overflow-x-auto block">
                          <MathContent content={rec.question.correct} inline />
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-subtle)]">
                      <div className="text-xs font-medium text-[var(--text-muted)] mb-1.5">
                        Explanation
                      </div>
                      <div className="overflow-x-auto">
                        <MathContent
                          content={rec.question.explanation || 'No detailed analysis provided.'}
                          className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)]"
                        />
                      </div>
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
