import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/cn';

/* --- Panel --- */
interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: 'none' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan' | 'accent';
  padded?: boolean;
  elevated?: boolean;
}

const ACCENT_TOP: Record<NonNullable<PanelProps['accent']>, string> = {
  none: '',
  accent: 'border-t-2 border-t-[var(--accent)]',
  sky: 'border-t-2 border-t-[var(--tone-sky)]',
  emerald: 'border-t-2 border-t-[var(--tone-emerald)]',
  amber: 'border-t-2 border-t-[var(--tone-amber)]',
  rose: 'border-t-2 border-t-[var(--tone-rose)]',
  violet: 'border-t-2 border-t-[var(--tone-violet)]',
  cyan: 'border-t-2 border-t-[var(--tone-sky)]',
};

export function Panel({
  accent = 'none',
  padded = true,
  elevated = false,
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <div
      className={cn(
        'rounded-2xl transition-colors',
        elevated ? 'glass-elevated' : 'glass-surface',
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
  tone?: 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan' | 'accent';
}

const BADGE_TONES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-[var(--bg-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  accent: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent-border)]',
  sky: 'bg-[var(--tone-sky-soft)] text-[var(--tone-sky)] border-[var(--tone-sky-border)]',
  emerald: 'bg-[var(--tone-emerald-soft)] text-[var(--tone-emerald)] border-[var(--tone-emerald-border)]',
  amber: 'bg-[var(--tone-amber-soft)] text-[var(--tone-amber)] border-[var(--tone-amber-border)]',
  rose: 'bg-[var(--tone-rose-soft)] text-[var(--tone-rose)] border-[var(--tone-rose-border)]',
  violet: 'bg-[var(--tone-violet-soft)] text-[var(--tone-violet)] border-[var(--tone-violet-border)]',
  cyan: 'bg-[var(--tone-sky-soft)] text-[var(--tone-sky)] border-[var(--tone-sky-border)]',
};

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-tight',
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
    'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] border border-[var(--accent-border)] shadow-sm',
  emerald:
    'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500/40 shadow-sm',
  secondary:
    'glass-pill hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border-[var(--border-strong)]',
  ghost:
    'bg-transparent hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent',
  danger:
    'bg-rose-600 hover:bg-rose-500 text-white border border-rose-500/40 shadow-sm',
};

const BTN_SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'px-3 py-1.5 min-h-[34px] text-xs rounded-xl',
  md: 'px-4 py-2 min-h-[40px] text-[13px] rounded-xl',
  lg: 'px-5 py-2.5 min-h-[44px] text-sm rounded-xl',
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
        'inline-flex items-center justify-center gap-2 font-medium transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]',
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
  tone?: 'default' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'accent';
  className?: string;
}

const VALUE_TONES: Record<NonNullable<MetricTileProps['tone']>, string> = {
  default: 'text-[var(--text-primary)]',
  accent: 'text-[var(--accent)]',
  sky: 'text-[var(--tone-sky)]',
  emerald: 'text-[var(--tone-emerald)]',
  amber: 'text-[var(--tone-amber)]',
  rose: 'text-[var(--tone-rose)]',
  violet: 'text-[var(--tone-violet)]',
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
        'glass-surface rounded-2xl px-4 py-3.5 flex flex-col justify-between gap-1.5',
        className
      )}
    >
      <span className="text-xs font-medium text-[var(--text-muted)]">
        {label}
      </span>
      <div className="flex items-baseline gap-2 min-w-0">
        <span
          className={cn(
            'font-mono text-2xl font-semibold tracking-tight tabular-nums truncate',
            VALUE_TONES[tone]
          )}
        >
          {value}
        </span>
        {sublabel && (
          <span className="text-xs font-medium text-[var(--text-muted)] font-mono shrink-0">
            {sublabel}
          </span>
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
  accentColor = 'text-[var(--accent)]',
  subtitle,
  badge,
  badgeTone = 'accent',
  backTo,
  backLabel = 'Back',
  actions,
}: PageHeaderProps) {
  return (
    <div className="mb-6 pb-5 border-b border-[var(--border-subtle)] flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {(backTo || badge) && (
          <div className="flex flex-wrap items-center gap-2.5 mb-2">
            {backTo && (
              <Link
                to={backTo}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors min-h-[32px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {backLabel}
              </Link>
            )}
            {badge && <Badge tone={badgeTone}>{badge}</Badge>}
          </div>
        )}
        <h1 className="font-editorial text-2xl sm:text-3xl font-medium tracking-[-0.015em] text-[var(--text-primary)]">
          {title}{' '}
          {accentWord && <span className={accentColor}>{accentWord}</span>}
        </h1>
        {subtitle && (
          <p className="mt-1.5 text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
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
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={backTo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3 py-1.5 min-h-[36px] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {backLabel}
          </Link>
          <div className="h-5 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="font-editorial text-base sm:text-lg font-medium tracking-tight text-[var(--text-primary)] truncate">
              {title}
            </h1>
            <Badge tone={accentTone} className="hidden sm:inline-flex shrink-0">
              {category}
            </Badge>
          </div>
        </div>
        {hud && <div className="flex flex-wrap items-center gap-3 sm:gap-4">{hud}</div>}
      </div>

      <div>{children}</div>

      {footerHint && (
        <div className="mt-4 flex items-center justify-center text-xs font-mono text-[var(--text-muted)] text-center">
          {footerHint}
        </div>
      )}
    </div>
  );
}
