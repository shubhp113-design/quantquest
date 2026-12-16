import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Building2,
  Shapes,
  Binary,
  Lock,
  Sigma,
  HelpCircle,
  ArrowLeftRight,
  TrendingUp,
  ArrowUpRight,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { readLocalJSON } from '@/lib/storage';
import { PageHeader, MetricTile, Badge } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

const ZAPN_PB_KEY = 'qq_zapn_pb_v2';

type ZapNGameKey =
  | 'balloon'
  | 'skyscraper'
  | 'shapeshift'
  | 'codecompare'
  | 'pincode'
  | 'numberbox'
  | 'figureitout'
  | 'theswitch'
  | 'stockmaster';

type AccentTone = 'sky' | 'violet' | 'emerald' | 'amber' | 'rose' | 'accent';

interface ZapNGameMeta {
  id: ZapNGameKey;
  to: string;
  title: string;
  domain: string;
  description: string;
  icon: LucideIcon;
  tone: AccentTone;
  iconBg: string;
  hoverBorder: string;
  ctaColor: string;
}

const ZAPN_GAMES: ZapNGameMeta[] = [
  {
    id: 'balloon',
    to: '/zap-n/balloon',
    title: 'Balloon Game',
    domain: 'Risk vs Reward',
    description:
      'Calibrate marginal risk under unknown pop thresholds. Pump to compound exposure or bank before rupture.',
    icon: Flame,
    tone: 'sky',
    iconBg: 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]',
    hoverBorder: 'hover:border-[var(--tone-sky-border)]',
    ctaColor: 'group-hover:text-[var(--tone-sky)]',
  },
  {
    id: 'skyscraper',
    to: '/zap-n/skyscraper',
    title: 'Skyscraper',
    domain: 'Logic & Planning',
    description:
      'Tower-of-London spatial planning. Replicate the target multi-peg block configuration in minimum moves.',
    icon: Building2,
    tone: 'violet',
    iconBg:
      'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] text-[var(--tone-violet)]',
    hoverBorder: 'hover:border-[var(--tone-violet-border)]',
    ctaColor: 'group-hover:text-[var(--tone-violet)]',
  },
  {
    id: 'shapeshift',
    to: '/zap-n/shapeshift',
    title: 'Shape Shift',
    domain: 'Rapid Attention',
    description:
      'High-frequency visual discrimination. Map geometric cues to directional inputs under strict latency telemetry.',
    icon: Shapes,
    tone: 'emerald',
    iconBg:
      'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]',
    hoverBorder: 'hover:border-[var(--tone-emerald-border)]',
    ctaColor: 'group-hover:text-[var(--tone-emerald)]',
  },
  {
    id: 'codecompare',
    to: '/zap-n/codecompare',
    title: 'Code Compare',
    domain: 'Data Accuracy',
    description:
      'Identify the exact matching alphanumeric sequence among near-identical distractors and ambiguous lookalikes.',
    icon: Binary,
    tone: 'amber',
    iconBg:
      'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]',
    hoverBorder: 'hover:border-[var(--tone-amber-border)]',
    ctaColor: 'group-hover:text-[var(--tone-amber)]',
  },
  {
    id: 'pincode',
    to: '/zap-n/pincode',
    title: 'Pin Code',
    domain: 'Working Memory',
    description:
      'Recall flashed numeric sequences across direct, reverse, and ascending sorted retrieval protocols.',
    icon: Lock,
    tone: 'rose',
    iconBg:
      'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]',
    hoverBorder: 'hover:border-[var(--tone-rose-border)]',
    ctaColor: 'group-hover:text-[var(--tone-rose)]',
  },
  {
    id: 'numberbox',
    to: '/zap-n/numberbox',
    title: 'Number Box',
    domain: 'Mental Math',
    description:
      'Combine constrained integer sets with arithmetic operators to hit exact target values under pressure.',
    icon: Sigma,
    tone: 'sky',
    iconBg: 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]',
    hoverBorder: 'hover:border-[var(--tone-sky-border)]',
    ctaColor: 'group-hover:text-[var(--tone-sky)]',
  },
  {
    id: 'figureitout',
    to: '/zap-n/figureitout',
    title: 'Figure It Out',
    domain: 'Inductive Reasoning',
    description:
      'Deduce latent classification rules across shape, color, and count attributes from live binary feedback.',
    icon: HelpCircle,
    tone: 'accent',
    iconBg: 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]',
    hoverBorder: 'hover:border-[var(--accent-border)]',
    ctaColor: 'group-hover:text-[var(--accent)]',
  },
  {
    id: 'theswitch',
    to: '/zap-n/theswitch',
    title: 'The Switch',
    domain: 'Task Switching',
    description:
      'Rapidly alternate between competing mathematical and logical classification rules with minimal switch cost.',
    icon: ArrowLeftRight,
    tone: 'amber',
    iconBg:
      'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]',
    hoverBorder: 'hover:border-[var(--tone-amber-border)]',
    ctaColor: 'group-hover:text-[var(--tone-amber)]',
  },
  {
    id: 'stockmaster',
    to: '/zap-n/stockmaster',
    title: 'Stock Master',
    domain: 'Reaction Timing',
    description:
      'Monitor moving market indicators and execute precision entries exactly when signals align with optimal zones.',
    icon: TrendingUp,
    tone: 'emerald',
    iconBg:
      'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]',
    hoverBorder: 'hover:border-[var(--tone-emerald-border)]',
    ctaColor: 'group-hover:text-[var(--tone-emerald)]',
  },
];

type RawPBValue = number | string | Record<string, unknown> | undefined | null;

function formatPersonalBest(id: ZapNGameKey, raw: RawPBValue): string | null {
  if (raw === undefined || raw === null) return null;

  if (typeof raw === 'string') {
    return raw.trim() ? raw : null;
  }

  if (typeof raw === 'object') {
    const label = raw.label ?? raw.display;
    if (typeof label === 'string' && label.trim()) return label;
    const numericCandidate = raw.score ?? raw.best ?? raw.value;
    if (typeof numericCandidate === 'number' && Number.isFinite(numericCandidate)) {
      return formatNumericPB(id, numericCandidate);
    }
    return null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return formatNumericPB(id, raw);
  }

  return null;
}

function formatNumericPB(id: ZapNGameKey, value: number): string {
  switch (id) {
    case 'balloon':
      return `$${value.toFixed(2)}`;
    case 'skyscraper':
      return `${value} solved`;
    case 'shapeshift':
      return `${value} hits`;
    case 'codecompare':
      return `${value} pts`;
    default:
      return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
}

export function ZapNSuitePage() {
  const [pbMap, setPbMap] = useState<Record<string, RawPBValue>>(() =>
    readLocalJSON<Record<string, RawPBValue>>(ZAPN_PB_KEY, {})
  );

  useEffect(() => {
    const sync = () => {
      setPbMap(readLocalJSON<Record<string, RawPBValue>>(ZAPN_PB_KEY, {}));
    };
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const recordedCount = ZAPN_GAMES.filter((g) => formatPersonalBest(g.id, pbMap[g.id]) !== null).length;
  const completionPct = Math.round((recordedCount / ZAPN_GAMES.length) * 100);

  return (
    <div>
      <PageHeader
        title="Zap-N"
        accentWord="Suite"
        accentColor="text-[var(--tone-amber)]"
        subtitle="Full 9-module quantitative cognitive assessment battery"
        badge="Cognitive Battery"
        badgeTone="amber"
        backTo="/"
        backLabel="Overview"
      />

      {/* Telemetry Summary Strip (deduplicated 3-tile layout) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 mb-7">
        <MetricTile
          label="Assessment Battery"
          value={ZAPN_GAMES.length}
          sublabel="Cognitive domains"
          tone="amber"
        />
        <MetricTile
          label="Benchmarks Logged"
          value={`${recordedCount}/${ZAPN_GAMES.length}`}
          sublabel="Local personal bests"
          tone={recordedCount > 0 ? 'emerald' : 'default'}
        />
        <MetricTile
          label="Battery Coverage"
          value={`${completionPct}%`}
          sublabel={
            recordedCount === ZAPN_GAMES.length
              ? 'Complete'
              : `${ZAPN_GAMES.length - recordedCount} remaining`
          }
          tone={recordedCount === ZAPN_GAMES.length ? 'emerald' : 'violet'}
        />
      </div>

      {/* 9-Game Launcher Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {ZAPN_GAMES.map((game) => {
          const Icon = game.icon;
          const pbDisplay = formatPersonalBest(game.id, pbMap[game.id]);

          return (
            <Link
              key={game.id}
              to={game.to}
              className={cn(
                'group glass-surface rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-surface-hover)]',
                game.hoverBorder
              )}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div
                    className={cn(
                      'w-10 h-10 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-105',
                      game.iconBg
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <Badge tone={game.tone}>{game.domain}</Badge>
                </div>

                <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)] tracking-tight mb-1.5">
                  {game.title}
                </h2>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)] mb-5">
                  {game.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)]">
                {pbDisplay ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--tone-emerald)]">
                    <Trophy className="w-3.5 h-3.5 text-[var(--tone-amber)]" />
                    PB: {pbDisplay}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
                    <Zap className="w-3 h-3" />
                    No PB yet
                  </span>
                )}

                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] transition-colors',
                    game.ctaColor
                  )}
                >
                  Launch
                  <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
