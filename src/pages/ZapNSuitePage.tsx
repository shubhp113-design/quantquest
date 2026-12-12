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

type AccentTone = 'sky' | 'violet' | 'emerald' | 'amber' | 'rose' | 'cyan';

interface ZapNGameMeta {
  id: ZapNGameKey;
  code: string;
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
    code: 'ZAP-01',
    to: '/zap-n/balloon',
    title: 'Balloon Game',
    domain: 'Risk vs Reward',
    description:
      'Calibrate marginal risk under unknown pop thresholds. Pump to compound exposure or bank before rupture.',
    icon: Flame,
    tone: 'sky',
    iconBg: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    hoverBorder: 'hover:border-sky-500/50',
    ctaColor: 'group-hover:text-sky-400',
  },
  {
    id: 'skyscraper',
    code: 'ZAP-02',
    to: '/zap-n/skyscraper',
    title: 'Skyscraper',
    domain: 'Logic & Planning',
    description:
      'Tower-of-London spatial planning. Replicate the target multi-peg block configuration in minimum moves.',
    icon: Building2,
    tone: 'violet',
    iconBg: 'bg-violet-500/15 border-violet-500/30 text-violet-400',
    hoverBorder: 'hover:border-violet-500/50',
    ctaColor: 'group-hover:text-violet-400',
  },
  {
    id: 'shapeshift',
    code: 'ZAP-03',
    to: '/zap-n/shapeshift',
    title: 'Shape Shift',
    domain: 'Rapid Attention',
    description:
      'High-frequency visual discrimination. Map geometric cues to directional inputs under strict latency telemetry.',
    icon: Shapes,
    tone: 'emerald',
    iconBg: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    hoverBorder: 'hover:border-emerald-500/50',
    ctaColor: 'group-hover:text-emerald-400',
  },
  {
    id: 'codecompare',
    code: 'ZAP-04',
    to: '/zap-n/codecompare',
    title: 'Code Compare',
    domain: 'Data Accuracy',
    description:
      'Identify the exact matching alphanumeric sequence among near-identical distractors and ambiguous lookalikes.',
    icon: Binary,
    tone: 'amber',
    iconBg: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
    hoverBorder: 'hover:border-amber-500/50',
    ctaColor: 'group-hover:text-amber-400',
  },
  {
    id: 'pincode',
    code: 'ZAP-05',
    to: '/zap-n/pincode',
    title: 'Pin Code',
    domain: 'Working Memory',
    description:
      'Recall flashed numeric sequences across direct, reverse, and ascending sorted retrieval protocols.',
    icon: Lock,
    tone: 'rose',
    iconBg: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
    hoverBorder: 'hover:border-rose-500/50',
    ctaColor: 'group-hover:text-rose-400',
  },
  {
    id: 'numberbox',
    code: 'ZAP-06',
    to: '/zap-n/numberbox',
    title: 'Number Box',
    domain: 'Mental Math',
    description:
      'Combine constrained integer sets with arithmetic operators to hit exact target values under pressure.',
    icon: Sigma,
    tone: 'cyan',
    iconBg: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400',
    hoverBorder: 'hover:border-cyan-500/50',
    ctaColor: 'group-hover:text-cyan-400',
  },
  {
    id: 'figureitout',
    code: 'ZAP-07',
    to: '/zap-n/figureitout',
    title: 'Figure It Out',
    domain: 'Inductive Reasoning',
    description:
      'Deduce latent classification rules across shape, color, and count attributes from live binary feedback.',
    icon: HelpCircle,
    tone: 'rose',
    iconBg: 'bg-pink-500/15 border-pink-500/30 text-pink-400',
    hoverBorder: 'hover:border-pink-500/50',
    ctaColor: 'group-hover:text-pink-400',
  },
  {
    id: 'theswitch',
    code: 'ZAP-08',
    to: '/zap-n/theswitch',
    title: 'The Switch',
    domain: 'Task Switching',
    description:
      'Rapidly alternate between competing mathematical and logical classification rules with minimal switch cost.',
    icon: ArrowLeftRight,
    tone: 'amber',
    iconBg: 'bg-yellow-500/15 border-yellow-500/30 text-yellow-400',
    hoverBorder: 'hover:border-yellow-500/50',
    ctaColor: 'group-hover:text-yellow-400',
  },
  {
    id: 'stockmaster',
    code: 'ZAP-09',
    to: '/zap-n/stockmaster',
    title: 'Stock Master',
    domain: 'Reaction Timing',
    description:
      'Monitor moving market indicators and execute precision entries exactly when signals align with optimal zones.',
    icon: TrendingUp,
    tone: 'cyan',
    iconBg: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400',
    hoverBorder: 'hover:border-cyan-500/50',
    ctaColor: 'group-hover:text-cyan-400',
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

  return (
    <div>
      <PageHeader
        title="ZAP-N"
        accentWord="SUITE"
        accentColor="text-amber-400"
        subtitle="Full 9-module quantitative cognitive assessment battery"
        badge="Cognitive Battery"
        badgeTone="amber"
        backTo="/"
        backLabel="Return to Desk"
      />

      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
        <MetricTile label="Assessment Modules" value={ZAPN_GAMES.length} sublabel="ACTIVE" tone="amber" />
        <MetricTile
          label="Benchmarks Logged"
          value={`${recordedCount}/${ZAPN_GAMES.length}`}
          sublabel="LOCAL PB"
          tone={recordedCount > 0 ? 'emerald' : 'default'}
        />
        <MetricTile label="Cognitive Domains" value={9} sublabel="PROFILED" tone="sky" />
        <MetricTile
          label="Protocol Status"
          value={recordedCount === ZAPN_GAMES.length ? 'COMPLETE' : 'READY'}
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
                'group relative rounded-xl bg-[#0c121e] border border-slate-800/90 p-5 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0f1727]',
                game.hoverBorder
              )}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div
                    className={cn(
                      'w-10 h-10 rounded-lg border flex items-center justify-center transition-transform group-hover:scale-105',
                      game.iconBg
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={game.tone}>{game.domain}</Badge>
                    <span className="font-mono text-[10px] text-slate-600">{game.code}</span>
                  </div>
                </div>

                <h2 className="text-lg font-bold text-slate-100 tracking-tight mb-1.5 group-hover:text-white">
                  {game.title}
                </h2>
                <p className="text-xs leading-relaxed text-slate-400 mb-5">{game.description}</p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-800/70">
                {pbDisplay ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    PB: {pbDisplay}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600">
                    <Zap className="w-3 h-3" />
                    No PB recorded
                  </span>
                )}

                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-slate-400 transition-colors',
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
