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

const TRACK_CODES: Record<FirmTrackId, string> = {
  mako: 'TRK-MKO',
  davinci: 'TRK-DVT',
  maven: 'TRK-MVN',
  susq_qe: 'TRK-SQE',
  susq_psa: 'TRK-PSA',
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
    iconBox: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    hoverBorder: 'hover:border-sky-500/50',
    bar: 'bg-sky-500',
    ctaHover: 'group-hover:text-sky-400',
    scoreText: 'text-sky-400',
  },
  cyan: {
    iconBox: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400',
    hoverBorder: 'hover:border-cyan-500/50',
    bar: 'bg-cyan-500',
    ctaHover: 'group-hover:text-cyan-400',
    scoreText: 'text-cyan-400',
  },
  rose: {
    iconBox: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
    hoverBorder: 'hover:border-rose-500/50',
    bar: 'bg-rose-500',
    ctaHover: 'group-hover:text-rose-400',
    scoreText: 'text-rose-400',
  },
  emerald: {
    iconBox: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    hoverBorder: 'hover:border-emerald-500/50',
    bar: 'bg-emerald-500',
    ctaHover: 'group-hover:text-emerald-400',
    scoreText: 'text-emerald-400',
  },
  amber: {
    iconBox: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
    hoverBorder: 'hover:border-amber-500/50',
    bar: 'bg-amber-500',
    ctaHover: 'group-hover:text-amber-400',
    scoreText: 'text-amber-400',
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
        title="COMPANY"
        accentWord="TRACKS"
        accentColor="text-sky-400"
        subtitle="Targeted trading firm assessment pools with KaTeX math rendering and full worked solutions"
        badge="5 Active Tracks"
        badgeTone="sky"
        backTo="/"
        backLabel="Quant Desk"
      />

      {/* Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
        <MetricTile
          label="Total Question Pool"
          value={stats.totalQuestions.toLocaleString()}
          sublabel="ITEMS"
          tone="sky"
        />
        <MetricTile
          label="Tracks Attempted"
          value={`${stats.completedCount}/${FIRM_TRACKS.length}`}
          sublabel="FIRMS"
          tone="emerald"
        />
        <MetricTile
          label="Avg Best Accuracy"
          value={stats.avgBest !== null ? `${stats.avgBest}%` : '—'}
          sublabel={stats.avgBest !== null ? 'LOCAL BEST' : 'UNRANKED'}
          tone={stats.avgBest !== null && stats.avgBest >= 80 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="Sessions Completed"
          value={stats.totalAttempts}
          sublabel="RUNS"
          tone="violet"
        />
      </div>

      {/* Track Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-7">
        {FIRM_TRACKS.map((track) => {
          const Icon = TRACK_ICONS[track.id];
          const style = ACCENT_STYLES[track.accent];
          const scoreRec = scores[track.id];

          return (
            <Link
              key={track.id}
              to={`/tracks/${track.id}`}
              className={cn(
                'group relative rounded-xl bg-[#0c121e] border border-slate-800/90 p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0f1727] overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.3)]',
                style.hoverBorder
              )}
            >
              {/* Subtle top accent stripe */}
              <div className={cn('absolute top-0 inset-x-0 h-[2px] opacity-80', style.bar)} />

              <div>
                <div className="flex items-start justify-between gap-3 mb-5">
                  <div
                    className={cn(
                      'w-11 h-11 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-105',
                      style.iconBox
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <Badge tone={track.format === 'mcq' ? 'sky' : 'emerald'}>
                      {track.format === 'mcq' ? 'MCQ' : 'OPEN RESPONSE'}
                    </Badge>
                    <span className="font-mono text-[10px] text-slate-600">
                      {TRACK_CODES[track.id]}
                    </span>
                  </div>
                </div>

                <h2 className="text-xl font-extrabold text-slate-50 tracking-tight mb-1 group-hover:text-white">
                  {track.name}
                </h2>
                <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-slate-500 mb-3">
                  {track.focus}
                </div>
                <p className="text-xs leading-relaxed text-slate-400 mb-5">
                  {track.description}
                </p>
              </div>

              <div>
                {/* Metrics row */}
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#070b13] border border-slate-800/80 p-3 mb-4">
                  <div>
                    <div className="text-[9px] font-mono uppercase tracking-[0.15em] text-slate-500">
                      Pool Size
                    </div>
                    <div className="font-mono text-sm font-bold text-slate-100 mt-0.5">
                      {track.questionCount.toLocaleString()}{' '}
                      <span className="text-[10px] font-normal text-slate-500">Qs</span>
                    </div>
                  </div>
                  <div className="border-l border-slate-800/80 pl-3">
                    <div className="text-[9px] font-mono uppercase tracking-[0.15em] text-slate-500 flex items-center gap-1">
                      <Trophy className="w-2.5 h-2.5 text-amber-400" />
                      Best Accuracy
                    </div>
                    <div
                      className={cn(
                        'font-mono text-sm font-bold mt-0.5',
                        scoreRec ? style.scoreText : 'text-slate-600'
                      )}
                    >
                      {scoreRec ? `${scoreRec.bestAccuracy}%` : '—'}
                      {scoreRec && (
                        <span className="text-[10px] font-normal text-slate-500 ml-1.5">
                          ({scoreRec.attempts}x)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-800/70">
                  <span
                    className={cn(
                      'text-[11px] font-mono font-bold uppercase tracking-[0.14em] text-slate-400 transition-colors',
                      style.ctaHover
                    )}
                  >
                    Initialize Assessment
                  </span>
                  <ArrowUpRight
                    className={cn(
                      'w-4 h-4 text-slate-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all',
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
      <Panel className="bg-[#090f1a]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-400">
          <div className="flex items-start gap-3">
            <Badge tone="sky" className="mt-0.5 shrink-0">
              MCQ
            </Badge>
            <p className="leading-relaxed">
              Multiple-choice assessments (Mako, Da Vinci, Maven) with instant option highlighting, keyboard selection (<span className="font-mono text-slate-300">A–D</span> / <span className="font-mono text-slate-300">1–4</span>), and full worked derivations.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Badge tone="emerald" className="mt-0.5 shrink-0">
              OPEN RESPONSE
            </Badge>
            <p className="leading-relaxed">
              Free-input assessments (Susquehanna QE &amp; PSA) accepting integers, decimals, simplified fractions, and exact strings with smart numeric equivalence grading and missed-item review.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
