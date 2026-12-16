import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Calculator,
  Cpu,
  Puzzle,
  Target,
  Trophy,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { readLocalJSON } from '@/lib/storage';
import { Badge, MetricTile, PageHeader, Panel } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';
import type { FirmTrackId, FirmTrackMeta } from '@/types';

export const FIRM_SCORES_KEY = 'qq_firm_scores_v2';

export interface FirmScoreRecord {
  bestAccuracy: number;
  lastAccuracy: number;
  attempts: number;
  lastPlayedAt: string;
  lastCorrect: number;
  lastTotal: number;
}

export type FirmScoresMap = Partial<Record<FirmTrackId, FirmScoreRecord>>;

export function readFirmScores(): FirmScoresMap {
  const raw = readLocalJSON<Record<string, unknown>>(FIRM_SCORES_KEY, {});
  const out: FirmScoresMap = {};
  const validIds: FirmTrackId[] = ['mako', 'davinci', 'maven', 'susq_qe', 'susq_psa'];

  for (const id of validIds) {
    const entry = raw[id];
    if (typeof entry === 'number') {
      out[id] = {
        bestAccuracy: entry,
        lastAccuracy: entry,
        attempts: 1,
        lastPlayedAt: '',
        lastCorrect: 0,
        lastTotal: 0,
      };
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Partial<FirmScoreRecord>;
      if (typeof obj.bestAccuracy === 'number') {
        out[id] = {
          bestAccuracy: obj.bestAccuracy,
          lastAccuracy: typeof obj.lastAccuracy === 'number' ? obj.lastAccuracy : obj.bestAccuracy,
          attempts: typeof obj.attempts === 'number' ? obj.attempts : 1,
          lastPlayedAt: typeof obj.lastPlayedAt === 'string' ? obj.lastPlayedAt : '',
          lastCorrect: typeof obj.lastCorrect === 'number' ? obj.lastCorrect : 0,
          lastTotal: typeof obj.lastTotal === 'number' ? obj.lastTotal : 0,
        };
      }
    }
  }

  return out;
}

export const FIRM_TRACKS: FirmTrackMeta[] = [
  {
    id: 'mako',
    name: 'Mako Trading',
    shortName: 'Mako',
    focus: 'Options & Volatility',
    description:
      'Rapid quantitative probability, mental calculations, and derivatives intuition modeled on Mako screeners.',
    format: 'mcq',
    questionCount: 705,
    accent: 'sky',
  },
  {
    id: 'davinci',
    name: 'Da Vinci Trading',
    shortName: 'Da Vinci',
    focus: 'Derivatives & Logic',
    description:
      'High-volume numerical comparison, order statistics, conditional expectation, and algebraic reasoning drills.',
    format: 'mcq',
    questionCount: 1006,
    accent: 'cyan',
  },
  {
    id: 'maven',
    name: 'Maven Securities',
    shortName: 'Maven',
    focus: 'Numerical Reasoning',
    description:
      'Sharp combinatorics, Bayes updates, game theory, and expected value multiple-choice assessments.',
    format: 'mcq',
    questionCount: 223,
    accent: 'rose',
  },
  {
    id: 'susq_qe',
    name: 'Susquehanna QE',
    shortName: 'SIG QE',
    focus: 'Quant Estimations',
    description:
      'Open-response SIG Quantitative Evaluation drills covering Markov chains, binomials, and exact EV calculations.',
    format: 'open',
    questionCount: 510,
    accent: 'emerald',
  },
  {
    id: 'susq_psa',
    name: 'Susquehanna PSA',
    shortName: 'SIG PSA',
    focus: 'Problem Solving',
    description:
      'SIG Problem Solving Assessment open-ended reasoning: optimization, grid paths, logic puzzles, and exact fractions.',
    format: 'open',
    questionCount: 258,
    accent: 'amber',
  },
];

const TRACK_ICONS: Record<FirmTrackId, LucideIcon> = {
  mako: Waves,
  davinci: Cpu,
  maven: Target,
  susq_qe: Calculator,
  susq_psa: Puzzle,
};

const ACCENT_STYLES: Record<
  FirmTrackMeta['accent'],
  {
    iconBox: string;
    hoverBorder: string;
    bar: string;
    ctaHover: string;
    scoreText: string;
  }
> = {
  sky: {
    iconBox:
      'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]',
    hoverBorder: 'hover:border-[var(--tone-sky-border)]',
    bar: 'bg-[var(--tone-sky)]',
    ctaHover: 'group-hover:text-[var(--tone-sky)]',
    scoreText: 'text-[var(--tone-sky)]',
  },
  cyan: {
    iconBox:
      'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] text-[var(--tone-violet)]',
    hoverBorder: 'hover:border-[var(--tone-violet-border)]',
    bar: 'bg-[var(--tone-violet)]',
    ctaHover: 'group-hover:text-[var(--tone-violet)]',
    scoreText: 'text-[var(--tone-violet)]',
  },
  rose: {
    iconBox:
      'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]',
    hoverBorder: 'hover:border-[var(--tone-rose-border)]',
    bar: 'bg-[var(--tone-rose)]',
    ctaHover: 'group-hover:text-[var(--tone-rose)]',
    scoreText: 'text-[var(--tone-rose)]',
  },
  emerald: {
    iconBox:
      'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]',
    hoverBorder: 'hover:border-[var(--tone-emerald-border)]',
    bar: 'bg-[var(--tone-emerald)]',
    ctaHover: 'group-hover:text-[var(--tone-emerald)]',
    scoreText: 'text-[var(--tone-emerald)]',
  },
  amber: {
    iconBox:
      'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]',
    hoverBorder: 'hover:border-[var(--tone-amber-border)]',
    bar: 'bg-[var(--tone-amber)]',
    ctaHover: 'group-hover:text-[var(--tone-amber)]',
    scoreText: 'text-[var(--tone-amber)]',
  },
};

export function FirmTracksPage() {
  const scores = useMemo(() => readFirmScores(), []);

  const stats = useMemo(() => {
    const totalQuestions = FIRM_TRACKS.reduce((sum, t) => sum + t.questionCount, 0);
    const attemptedTracks = FIRM_TRACKS.filter((t) => scores[t.id] !== undefined);
    const totalAttempts = attemptedTracks.reduce(
      (sum, t) => sum + (scores[t.id]?.attempts ?? 0),
      0
    );
    const avgBest =
      attemptedTracks.length > 0
        ? Math.round(
            attemptedTracks.reduce((sum, t) => sum + (scores[t.id]?.bestAccuracy ?? 0), 0) /
              attemptedTracks.length
          )
        : null;

    return {
      totalQuestions,
      completedCount: attemptedTracks.length,
      totalAttempts,
      avgBest,
    };
  }, [scores]);

  return (
    <div>
      <PageHeader
        title="Company"
        accentWord="Tracks"
        subtitle="Targeted trading firm assessment pools with KaTeX math rendering and full worked solutions."
        badge="5 firm tracks"
        badgeTone="accent"
        backTo="/"
        backLabel="Overview"
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mb-7">
        <MetricTile
          label="Total question pool"
          value={stats.totalQuestions.toLocaleString()}
          sublabel="items"
          tone="sky"
        />
        <MetricTile
          label="Tracks attempted"
          value={`${stats.completedCount}/${FIRM_TRACKS.length}`}
          sublabel="firms"
          tone="emerald"
        />
        <MetricTile
          label="Average best accuracy"
          value={stats.avgBest !== null ? `${stats.avgBest}%` : '—'}
          sublabel={stats.avgBest !== null ? 'local best' : 'unranked'}
          tone={stats.avgBest !== null && stats.avgBest >= 80 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="Sessions completed"
          value={stats.totalAttempts}
          sublabel="runs"
          tone="violet"
        />
      </div>

      {/* Track Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5 mb-7">
        {FIRM_TRACKS.map((track) => {
          const Icon = TRACK_ICONS[track.id];
          const style = ACCENT_STYLES[track.accent];
          const scoreRec = scores[track.id];

          return (
            <Link
              key={track.id}
              to={`/tracks/${track.id}`}
              className={cn(
                'group relative rounded-2xl glass-surface p-5 sm:p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-surface-hover)] overflow-hidden',
                style.hoverBorder
              )}
            >
              {/* Subtle top accent stripe */}
              <div className={cn('absolute top-0 inset-x-0 h-[2px] opacity-85', style.bar)} />

              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div
                    className={cn(
                      'w-11 h-11 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-105',
                      style.iconBox
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <Badge tone={track.format === 'mcq' ? 'sky' : 'emerald'}>
                    {track.format === 'mcq' ? 'MCQ' : 'Open response'}
                  </Badge>
                </div>

                <h2 className="font-editorial text-xl font-medium text-[var(--text-primary)] tracking-tight mb-1">
                  {track.name}
                </h2>
                <div className="text-xs font-medium text-[var(--text-muted)] mb-3">
                  {track.focus}
                </div>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] mb-5">
                  {track.description}
                </p>
              </div>

              <div>
                {/* Metrics row */}
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5 mb-4">
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      Pool size
                    </div>
                    <div className="font-mono text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                      {track.questionCount.toLocaleString()}{' '}
                      <span className="text-[11px] font-normal text-[var(--text-muted)]">Qs</span>
                    </div>
                  </div>
                  <div className="border-l border-[var(--border-subtle)] pl-3">
                    <div className="text-[11px] font-medium text-[var(--text-muted)] flex items-center gap-1">
                      <Trophy className="w-3 h-3 text-[var(--tone-amber)]" />
                      Best accuracy
                    </div>
                    <div
                      className={cn(
                        'font-mono text-sm font-semibold mt-0.5',
                        scoreRec ? style.scoreText : 'text-[var(--text-muted)]'
                      )}
                    >
                      {scoreRec ? `${scoreRec.bestAccuracy}%` : '—'}
                      {scoreRec && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
                          ({scoreRec.attempts}×)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)] min-h-[32px]">
                  <span
                    className={cn(
                      'text-xs font-medium text-[var(--text-secondary)] transition-colors',
                      style.ctaHover
                    )}
                  >
                    Start assessment
                  </span>
                  <ArrowUpRight
                    className={cn(
                      'w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all',
                      style.ctaHover
                    )}
                  />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Format Legend Panel */}
      <Panel>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[var(--text-secondary)]">
          <div className="flex items-start gap-3">
            <Badge tone="sky" className="mt-0.5 shrink-0">
              MCQ
            </Badge>
            <p className="leading-relaxed">
              Multiple-choice assessments (Mako, Da Vinci, Maven) with instant option highlighting,
              keyboard selection (
              <span className="font-mono text-[var(--text-primary)]">A–D</span> /{' '}
              <span className="font-mono text-[var(--text-primary)]">1–4</span>), and full worked
              derivations.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Badge tone="emerald" className="mt-0.5 shrink-0">
              Open response
            </Badge>
            <p className="leading-relaxed">
              Free-input assessments (Susquehanna QE &amp; PSA) accepting integers, decimals,
              simplified fractions, and exact strings with smart numeric equivalence grading and
              missed-item review.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
