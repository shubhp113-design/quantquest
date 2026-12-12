import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/cn';

/* --- Panel --- */
interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: 'none' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan';
  padded?: boolean;
}

const ACCENT_TOP: Record<NonNullable<PanelProps['accent']>, string> = {
  none: '',
  sky: 'border-t-2 border-t-sky-500/80',
  emerald: 'border-t-2 border-t-emerald-500/80',
  amber: 'border-t-2 border-t-amber-500/80',
  rose: 'border-t-2 border-t-rose-500/80',
  violet: 'border-t-2 border-t-violet-500/80',
  cyan: 'border-t-2 border-t-cyan-500/80',
};

export function Panel({
  accent = 'none',
  padded = true,
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <div
      className={cn(
        'rounded-xl bg-[#0c121e] border border-slate-800/90 shadow-[0_8px_30px_rgba(0,0,0,0.35)]',
        ACCENT_TOP[accent],
        padded && 'p-5 lg:p-6',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/* --- Badge --- */
interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan';
}

const BADGE_TONES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-slate-800/80 text-slate-300 border-slate-700/80',
  sky: 'bg-sky-500/10 text-sky-400 border-sky-500/25',
  emerald: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  amber: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  rose: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
  violet: 'bg-violet-500/10 text-violet-400 border-violet-500/25',
  cyan: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25',
};

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]',
        BADGE_TONES[tone],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/* --- Button --- */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'emerald';
  size?: 'sm' | 'md' | 'lg';
}

const BTN_VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-sky-600 hover:bg-sky-500 text-white border border-sky-500/50 shadow-sm shadow-sky-950/50',
  emerald:
    'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500/50 shadow-sm shadow-emerald-950/50',
  secondary:
    'bg-slate-800/90 hover:bg-slate-700/90 text-slate-200 border border-slate-700/90',
  ghost: 'bg-transparent hover:bg-slate-800/60 text-slate-400 hover:text-slate-100 border border-transparent',
  danger: 'bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-500/50',
};

const BTN_SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'px-3 py-1.5 text-xs rounded-lg',
  md: 'px-4 py-2 text-xs rounded-lg',
  lg: 'px-5 py-3 text-sm rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-semibold tracking-wide transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]',
        BTN_VARIANTS[variant],
        BTN_SIZES[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* --- MetricTile --- */
interface MetricTileProps {
  label: string;
  value: React.ReactNode;
  sublabel?: string;
  tone?: 'default' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';
  className?: string;
}

const VALUE_TONES: Record<NonNullable<MetricTileProps['tone']>, string> = {
  default: 'text-slate-100',
  sky: 'text-sky-400',
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  violet: 'text-violet-400',
};

export function MetricTile({
  label,
  value,
  sublabel,
  tone = 'default',
  className,
}: MetricTileProps) {
  return (
    <div
      className={cn(
        'rounded-xl bg-[#0c121e] border border-slate-800/90 px-4 py-3.5 flex flex-col justify-between',
        className
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
        {label}
      </span>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className={cn('font-mono text-2xl font-bold tracking-tight tabular-nums', VALUE_TONES[tone])}>
          {value}
        </span>
        {sublabel && (
          <span className="text-[11px] font-medium text-slate-500 font-mono">{sublabel}</span>
        )}
      </div>
    </div>
  );
}

/* --- PageHeader --- */
interface PageHeaderProps {
  title: string;
  accentWord?: string;
  accentColor?: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: BadgeProps['tone'];
  backTo?: string;
  backLabel?: string;
  actions?: React.ReactNode;
}

export function PageHeader({
  title,
  accentWord,
  accentColor = 'text-sky-400',
  subtitle,
  badge,
  badgeTone = 'sky',
  backTo,
  backLabel = 'Back',
  actions,
}: PageHeaderProps) {
  return (
    <div className="mb-6 pb-5 border-b border-slate-800/80 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-3 mb-2">
          {backTo && (
            <Link
              to={backTo}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-400 hover:text-slate-100 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {backLabel}
            </Link>
          )}
          {badge && <Badge tone={badgeTone}>{badge}</Badge>}
        </div>
        <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-slate-50">
          {title}{' '}
          {accentWord && <span className={accentColor}>{accentWord}</span>}
        </h1>
        {subtitle && (
          <p className="mt-1 text-xs font-medium text-slate-400 tracking-wide">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

/* --- GameShell (for Zap-N & focused drills) --- */
interface GameShellProps {
  title: string;
  category: string;
  backTo: string;
  backLabel?: string;
  accentTone?: BadgeProps['tone'];
  hud?: React.ReactNode;
  footerHint?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function GameShell({
  title,
  category,
  backTo,
  backLabel = 'Zap-N Suite',
  accentTone = 'amber',
  hud,
  footerHint,
  children,
  maxWidthClass = 'max-w-5xl',
}: GameShellProps) {
  return (
    <div className={cn('mx-auto w-full', maxWidthClass)}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0c121e] border border-slate-800/90 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link
            to={backTo}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 hover:text-slate-100 hover:border-slate-700 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {backLabel}
          </Link>
          <div className="h-5 w-px bg-slate-800 hidden sm:block" />
          <div className="flex items-center gap-2.5">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-100">
              {title}
            </h1>
            <Badge tone={accentTone} className="hidden sm:inline-flex">
              {category}
            </Badge>
          </div>
        </div>
        {hud && <div className="flex items-center gap-4">{hud}</div>}
      </div>

      <div>{children}</div>

      {footerHint && (
        <div className="mt-4 flex items-center justify-center text-[11px] font-mono text-slate-500">
          {footerHint}
        </div>
      )}
    </div>
  );
}
