import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Dices,
  Spade,
  ArrowUpRight,
  BarChart3,
  Activity,
  RotateCcw,
  Lock,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
} from 'lucide-react';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { Panel, Badge, Button, MetricTile, PageHeader } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';

export const MARKET_HISTORY_KEY = 'qq_market_history_v2';

export interface MarketSessionRecord {
  id: string;
  mode: 'dice' | 'cards';
  difficulty: 'easy' | 'medium' | 'hard' | 'custom';
  startingCapital: number;
  finalBalance: number;
  netPnl: number;
  rounds: number;
  tradesExecuted: number;
  positiveEvTrades: number;
  eventsEnabled: boolean;
  pnlCheckEnabled: boolean;
  pnlPenalties: number;
  playedAt: string;
}

export function appendMarketSession(record: MarketSessionRecord): void {
  const existing = readLocalJSON<MarketSessionRecord[]>(MARKET_HISTORY_KEY, []);
  const updated = [record, ...existing].slice(0, 200);
  writeLocalJSON(MARKET_HISTORY_KEY, updated);
}

function formatCurrencySigned(value: number): string {
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  if (value > 0) return `+$${abs}`;
  if (value < 0) return `-$${abs}`;
  return '$0';
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '—';
  }
}

export function MarketSuitePage() {
  const [history, setHistory] = useState<MarketSessionRecord[]>(() =>
    readLocalJSON<MarketSessionRecord[]>(MARKET_HISTORY_KEY, [])
  );
  const [confirmReset, setConfirmReset] = useState(false);

  const stats = useMemo(() => {
    const totalSessions = history.length;
    const cumulativePnl = history.reduce((acc, s) => acc + s.netPnl, 0);
    const winningSessions = history.filter((s) => s.netPnl > 0).length;
    const winRate = totalSessions > 0 ? Math.round((winningSessions / totalSessions) * 100) : 0;
    const bestPnl =
      totalSessions > 0 ? Math.max(...history.map((s) => s.netPnl)) : null;

    const diceSessions = history.filter((s) => s.mode === 'dice');
    const cardsSessions = history.filter((s) => s.mode === 'cards');

    const dicePnl = diceSessions.reduce((acc, s) => acc + s.netPnl, 0);
    const cardsPnl = cardsSessions.reduce((acc, s) => acc + s.netPnl, 0);

    const totalTrades = history.reduce((acc, s) => acc + s.tradesExecuted, 0);
    const totalPositiveEv = history.reduce((acc, s) => acc + s.positiveEvTrades, 0);
    const evRate = totalTrades > 0 ? Math.round((totalPositiveEv / totalTrades) * 100) : null;

    return {
      totalSessions,
      cumulativePnl,
      winRate,
      winningSessions,
      bestPnl,
      diceCount: diceSessions.length,
      dicePnl,
      cardsCount: cardsSessions.length,
      cardsPnl,
      evRate,
    };
  }, [history]);

  function handleResetHistory() {
    writeLocalJSON<MarketSessionRecord[]>(MARKET_HISTORY_KEY, []);
    setHistory([]);
    setConfirmReset(false);
  }

  return (
    <div>
      <PageHeader
        title="Trading"
        accentWord="Desk"
        accentColor="text-[var(--tone-emerald)]"
        subtitle="Market making, expected value pricing, and spread-execution simulations"
        badge="Desk Live"
        badgeTone="emerald"
        backTo="/"
        backLabel="Overview"
        actions={
          history.length > 0 ? (
            confirmReset ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] px-3 py-1.5">
                <span className="text-xs font-medium text-[var(--tone-rose)]">
                  Clear desk PnL?
                </span>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={handleResetHistory}
                >
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => setConfirmReset(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Desk History
              </Button>
            )
          ) : undefined
        }
      />

      {/* Aggregated Desk KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mb-7">
        <MetricTile
          label="Cumulative Sim PnL"
          value={formatCurrencySigned(stats.cumulativePnl)}
          sublabel={stats.totalSessions > 0 ? 'Net' : 'No trades'}
          tone={
            stats.cumulativePnl > 0
              ? 'emerald'
              : stats.cumulativePnl < 0
                ? 'rose'
                : 'default'
          }
        />
        <MetricTile
          label="Sessions Played"
          value={stats.totalSessions}
          sublabel={
            stats.evRate !== null ? `${stats.evRate}% +EV` : 'Dice & Cards'
          }
          tone="sky"
        />
        <MetricTile
          label="Session Win Rate"
          value={stats.totalSessions > 0 ? `${stats.winRate}%` : '—'}
          sublabel={
            stats.totalSessions > 0
              ? `${stats.winningSessions}/${stats.totalSessions} green`
              : 'Pending'
          }
          tone={stats.winRate >= 50 && stats.totalSessions > 0 ? 'emerald' : 'default'}
        />
        <MetricTile
          label="Best Session PnL"
          value={stats.bestPnl !== null ? formatCurrencySigned(stats.bestPnl) : '—'}
          sublabel={stats.bestPnl !== null ? 'Peak' : 'Unset'}
          tone={
            stats.bestPnl !== null && stats.bestPnl > 0
              ? 'amber'
              : stats.bestPnl !== null && stats.bestPnl < 0
                ? 'rose'
                : 'default'
          }
        />
      </div>

      {/* Active Simulation Desks */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-medium text-[var(--text-muted)]">
          Simulation Desks
        </h2>
        <span className="text-xs font-mono text-[var(--text-muted)]">
          2 Active • 2 Roadmap
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-4">
        {/* Market Making Dice */}
        <Link
          to="/market/dice"
          className="group glass-surface rounded-2xl border-t-2 border-t-[var(--tone-emerald)] p-5 sm:p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-surface-hover)] hover:border-[var(--tone-emerald-border)]"
        >
          <div>
            <div className="flex items-start justify-between mb-4">
              <div className="w-11 h-11 rounded-xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] flex items-center justify-center text-[var(--tone-emerald)] transition-transform group-hover:scale-105">
                <Dices className="w-5 h-5" />
              </div>
              <Badge tone="emerald">Active</Badge>
            </div>

            <h3 className="font-editorial text-xl font-medium text-[var(--text-primary)] tracking-tight mb-2">
              Market Making Dice
            </h3>
            <p className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)] mb-5">
              Calculate Expected Value (EV) with hidden dice (1–6), price quotes under random market
              events (High, Low, Ends, Even/Odd, Lucky 1), size positions against capital limits,
              and verify settlement PnL under clock pressure.
            </p>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3 mb-5 font-mono text-xs">
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Die EV</div>
                <div className="text-[var(--text-primary)] font-semibold mt-0.5">3.50</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Sessions</div>
                <div className="text-[var(--text-primary)] font-semibold mt-0.5">
                  {stats.diceCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Cum. PnL</div>
                <div
                  className={cn(
                    'font-semibold mt-0.5',
                    stats.dicePnl > 0
                      ? 'text-[var(--tone-emerald)]'
                      : stats.dicePnl < 0
                        ? 'text-[var(--tone-rose)]'
                        : 'text-[var(--text-muted)]'
                  )}
                >
                  {stats.diceCount > 0 ? formatCurrencySigned(stats.dicePnl) : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-[var(--border-subtle)]">
            <span className="text-xs font-medium text-[var(--tone-emerald)] transition-colors">
              Launch Dice Desk
            </span>
            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--tone-emerald)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
          </div>
        </Link>

        {/* Market Making Cards */}
        <Link
          to="/market/cards"
          className="group glass-surface rounded-2xl border-t-2 border-t-[var(--tone-sky)] p-5 sm:p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-surface-hover)] hover:border-[var(--tone-sky-border)]"
        >
          <div>
            <div className="flex items-start justify-between mb-4">
              <div className="w-11 h-11 rounded-xl bg-[var(--tone-sky-soft)] border border-[var(--tone-sky-border)] flex items-center justify-center text-[var(--tone-sky)] transition-transform group-hover:scale-105">
                <Spade className="w-5 h-5" />
              </div>
              <Badge tone="sky">Active</Badge>
            </div>

            <h3 className="font-editorial text-xl font-medium text-[var(--text-primary)] tracking-tight mb-2">
              Market Making Cards
            </h3>
            <p className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)] mb-5">
              Trade hidden playing cards valued 2–14 (J=11, Q=12, K=13, A=14). Master suit-specific
              events (Red ♥♦ vs Black ♣♠), high/low cutoffs, parity filters, and Ace-zero shocks
              with wider card-variance quotes.
            </p>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3 mb-5 font-mono text-xs">
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Card EV</div>
                <div className="text-[var(--text-primary)] font-semibold mt-0.5">8.00</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Sessions</div>
                <div className="text-[var(--text-primary)] font-semibold mt-0.5">
                  {stats.cardsCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Cum. PnL</div>
                <div
                  className={cn(
                    'font-semibold mt-0.5',
                    stats.cardsPnl > 0
                      ? 'text-[var(--tone-emerald)]'
                      : stats.cardsPnl < 0
                        ? 'text-[var(--tone-rose)]'
                        : 'text-[var(--text-muted)]'
                  )}
                >
                  {stats.cardsCount > 0 ? formatCurrencySigned(stats.cardsPnl) : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-[var(--border-subtle)]">
            <span className="text-xs font-medium text-[var(--tone-sky)] transition-colors">
              Launch Cards Desk
            </span>
            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--tone-sky)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
          </div>
        </Link>
      </div>

      {/* Compact Roadmap Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-7">
        <div className="glass-surface rounded-2xl px-4 py-3.5 flex items-center gap-3.5 opacity-80">
          <div className="w-9 h-9 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Order Book Sim
              </h3>
              <Badge tone="neutral" className="shrink-0">
                <Lock className="w-2.5 h-2.5" />
                Soon
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
              L2 depth-of-book imbalance and block execution simulator
            </p>
          </div>
        </div>

        <div className="glass-surface rounded-2xl px-4 py-3.5 flex items-center gap-3.5 opacity-80">
          <div className="w-9 h-9 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Spread Scalper
              </h3>
              <Badge tone="neutral" className="shrink-0">
                <Lock className="w-2.5 h-2.5" />
                Soon
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
              Two-sided bid/ask quoting with inventory skew control
            </p>
          </div>
        </div>
      </div>

      {/* Recent Desk Sessions */}
      <Panel accent="none">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
              Recent Desk Sessions
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Local audit log of completed market-making sessions
            </p>
          </div>
          <Badge tone="neutral">{history.length} Recorded</Badge>
        </div>

        {history.length === 0 ? (
          <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] py-10 px-6 text-center">
            <p className="text-xs font-mono text-[var(--text-secondary)]">
              No completed trading sessions recorded yet.
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Complete a session in Market Making Dice or Cards to populate desk history.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Summary Cards */}
            <div className="md:hidden space-y-2.5">
              {history.slice(0, 12).map((session) => {
                const evPct =
                  session.tradesExecuted > 0
                    ? `${Math.round((session.positiveEvTrades / session.tradesExecuted) * 100)}%`
                    : '—';
                return (
                  <div
                    key={session.id}
                    className="glass-surface rounded-xl p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone={session.mode === 'dice' ? 'emerald' : 'sky'}>
                          {session.mode === 'dice' ? 'Dice' : 'Cards'}
                        </Badge>
                        <span className="text-xs font-mono text-[var(--text-muted)]">
                          {formatShortDate(session.playedAt)}
                        </span>
                        <span className="text-[11px] font-mono uppercase text-[var(--text-secondary)]">
                          {session.difficulty}
                        </span>
                      </div>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums shrink-0',
                          session.netPnl > 0
                            ? 'text-[var(--tone-emerald)]'
                            : session.netPnl < 0
                              ? 'text-[var(--tone-rose)]'
                              : 'text-[var(--text-muted)]'
                        )}
                      >
                        {session.netPnl > 0 ? (
                          <TrendingUp className="w-3.5 h-3.5" />
                        ) : session.netPnl < 0 ? (
                          <TrendingDown className="w-3.5 h-3.5" />
                        ) : null}
                        {formatCurrencySigned(session.netPnl)}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-2.5 py-2 font-mono text-xs">
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Rounds</div>
                        <div className="text-[var(--text-primary)] font-semibold">
                          {session.rounds}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">+EV Rate</div>
                        <div className="text-[var(--text-primary)] font-semibold">{evPct}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-[var(--text-muted)]">Final Bal</div>
                        <div className="text-[var(--text-primary)] font-semibold">
                          ${session.finalBalance.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {(session.eventsEnabled || session.pnlCheckEnabled) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {session.eventsEnabled && (
                          <span className="rounded-md bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-2 py-0.5 text-[10px] font-medium text-[var(--tone-violet)]">
                            Events
                          </span>
                        )}
                        {session.pnlCheckEnabled && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-2 py-0.5 text-[10px] font-medium text-[var(--tone-amber)]">
                            <ShieldCheck className="w-2.5 h-2.5" />
                            Verify PnL
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Desk</th>
                    <th className="py-2.5 pr-4 font-medium">Preset</th>
                    <th className="py-2.5 pr-4 font-medium">Rules</th>
                    <th className="py-2.5 pr-4 text-right font-medium">Rounds</th>
                    <th className="py-2.5 pr-4 text-right font-medium">+EV Rate</th>
                    <th className="py-2.5 pr-4 text-right font-medium">Final Bal</th>
                    <th className="py-2.5 text-right font-medium">Net PnL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-xs">
                  {history.slice(0, 12).map((session) => {
                    const evPct =
                      session.tradesExecuted > 0
                        ? `${Math.round((session.positiveEvTrades / session.tradesExecuted) * 100)}%`
                        : '—';
                    return (
                      <tr
                        key={session.id}
                        className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                      >
                        <td className="py-2.5 pr-4 text-[var(--text-muted)] whitespace-nowrap">
                          {formatShortDate(session.playedAt)}
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">
                          <Badge tone={session.mode === 'dice' ? 'emerald' : 'sky'}>
                            {session.mode === 'dice' ? 'Dice' : 'Cards'}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-4 text-[var(--text-secondary)] uppercase text-[11px]">
                          {session.difficulty}
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {session.eventsEnabled && (
                              <span className="rounded-md bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-1.5 py-0.5 text-[10px] text-[var(--tone-violet)]">
                                Events
                              </span>
                            )}
                            {session.pnlCheckEnabled && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-1.5 py-0.5 text-[10px] text-[var(--tone-amber)]">
                                <ShieldCheck className="w-2.5 h-2.5" />
                                Verify
                              </span>
                            )}
                            {!session.eventsEnabled && !session.pnlCheckEnabled && (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                Standard
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4 text-right text-[var(--text-secondary)]">
                          {session.rounds}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-[var(--text-secondary)]">
                          {evPct}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-[var(--text-primary)]">
                          ${session.finalBalance.toFixed(2)}
                        </td>
                        <td
                          className={cn(
                            'py-2.5 text-right font-bold whitespace-nowrap',
                            session.netPnl > 0
                              ? 'text-[var(--tone-emerald)]'
                              : session.netPnl < 0
                                ? 'text-[var(--tone-rose)]'
                                : 'text-[var(--text-muted)]'
                          )}
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            {session.netPnl > 0 ? (
                              <TrendingUp className="w-3 h-3" />
                            ) : session.netPnl < 0 ? (
                              <TrendingDown className="w-3 h-3" />
                            ) : null}
                            {formatCurrencySigned(session.netPnl)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
