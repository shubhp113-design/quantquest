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
  Clock,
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
        title="TRADING"
        accentWord="DESK"
        accentColor="text-emerald-400"
        subtitle="Market making, expected value pricing, and spread-execution simulation suite"
        badge="MKT-06 • Desk Live"
        badgeTone="emerald"
        backTo="/"
        backLabel="Hub"
        actions={
          history.length > 0 ? (
            confirmReset ? (
              <div className="flex items-center gap-2 rounded-lg bg-rose-950/50 border border-rose-500/30 px-3 py-1.5">
                <span className="text-[11px] font-mono text-rose-300">Clear desk PnL?</span>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={handleResetHistory}
                >
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmReset(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
        <MetricTile
          label="Cumulative Sim PnL"
          value={formatCurrencySigned(stats.cumulativePnl)}
          sublabel={stats.totalSessions > 0 ? 'NET' : 'NO TRADES'}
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
            stats.evRate !== null ? `${stats.evRate}% +EV` : 'DICE & CARDS'
          }
          tone="sky"
        />
        <MetricTile
          label="Session Win Rate"
          value={stats.totalSessions > 0 ? `${stats.winRate}%` : '—'}
          sublabel={
            stats.totalSessions > 0
              ? `${history.filter((s) => s.netPnl > 0).length}/${stats.totalSessions} GREEN`
              : 'PENDING'
          }
          tone={stats.winRate >= 50 && stats.totalSessions > 0 ? 'emerald' : 'default'}
        />
        <MetricTile
          label="Best Session PnL"
          value={stats.bestPnl !== null ? formatCurrencySigned(stats.bestPnl) : '—'}
          sublabel={stats.bestPnl !== null ? 'PEAK' : 'UNSET'}
          tone={
            stats.bestPnl !== null && stats.bestPnl > 0
              ? 'amber'
              : stats.bestPnl !== null && stats.bestPnl < 0
                ? 'rose'
                : 'default'
          }
        />
      </div>

      {/* Active Desks + Roadmap */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[11px] font-mono font-semibold uppercase tracking-[0.18em] text-slate-500">
          Simulation Desks
        </h2>
        <span className="text-[11px] font-mono text-slate-600">
          2 Active • 2 Roadmap
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-7">
        {/* Market Making Dice */}
        <Link
          to="/market/dice"
          className="group relative rounded-xl bg-[#0c121e] border border-slate-800/90 border-t-2 border-t-emerald-500/80 p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-500/50 hover:bg-[#0f1727] shadow-[0_8px_30px_rgba(0,0,0,0.35)]"
        >
          <div>
            <div className="flex items-start justify-between mb-5">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 transition-transform group-hover:scale-105">
                <Dices className="w-5 h-5" />
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="emerald">Active</Badge>
                <span className="font-mono text-[10px] text-slate-600">SIM-01</span>
              </div>
            </div>

            <h3 className="text-xl font-extrabold text-slate-50 tracking-tight mb-2 group-hover:text-white">
              Market Making Dice
            </h3>
            <p className="text-xs leading-relaxed text-slate-400 mb-5">
              Calculate Expected Value (EV) with hidden dice (1–6), price quotes under random market
              events (High, Low, Ends, Even/Odd, Lucky 1), size positions against capital limits,
              and verify settlement PnL under clock pressure.
            </p>

            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#06090f]/80 border border-slate-800/80 p-3 mb-5 font-mono text-[11px]">
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Die EV</div>
                <div className="text-slate-200 font-semibold mt-0.5">3.50</div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Sessions</div>
                <div className="text-slate-200 font-semibold mt-0.5">{stats.diceCount}</div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Cum. PnL</div>
                <div
                  className={cn(
                    'font-semibold mt-0.5',
                    stats.dicePnl > 0
                      ? 'text-emerald-400'
                      : stats.dicePnl < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                  )}
                >
                  {stats.diceCount > 0 ? formatCurrencySigned(stats.dicePnl) : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-slate-800/80">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-emerald-400 group-hover:text-emerald-300 transition-colors">
              Launch Dice Desk
            </span>
            <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
          </div>
        </Link>

        {/* Market Making Cards */}
        <Link
          to="/market/cards"
          className="group relative rounded-xl bg-[#0c121e] border border-slate-800/90 border-t-2 border-t-sky-500/80 p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-500/50 hover:bg-[#0f1727] shadow-[0_8px_30px_rgba(0,0,0,0.35)]"
        >
          <div>
            <div className="flex items-start justify-between mb-5">
              <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 transition-transform group-hover:scale-105">
                <Spade className="w-5 h-5" />
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="sky">Active</Badge>
                <span className="font-mono text-[10px] text-slate-600">SIM-02</span>
              </div>
            </div>

            <h3 className="text-xl font-extrabold text-slate-50 tracking-tight mb-2 group-hover:text-white">
              Market Making Cards
            </h3>
            <p className="text-xs leading-relaxed text-slate-400 mb-5">
              Trade hidden playing cards valued 2–14 (J=11, Q=12, K=13, A=14). Master suit-specific
              events (Red ♥♦ vs Black ♣♠), high/low cutoffs, parity filters, and Ace-zero shocks
              with wider card-variance quotes.
            </p>

            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#06090f]/80 border border-slate-800/80 p-3 mb-5 font-mono text-[11px]">
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Card EV</div>
                <div className="text-slate-200 font-semibold mt-0.5">8.00</div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Sessions</div>
                <div className="text-slate-200 font-semibold mt-0.5">{stats.cardsCount}</div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-500">Cum. PnL</div>
                <div
                  className={cn(
                    'font-semibold mt-0.5',
                    stats.cardsPnl > 0
                      ? 'text-emerald-400'
                      : stats.cardsPnl < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                  )}
                >
                  {stats.cardsCount > 0 ? formatCurrencySigned(stats.cardsPnl) : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-slate-800/80">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-400 group-hover:text-sky-300 transition-colors">
              Launch Cards Desk
            </span>
            <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-sky-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
          </div>
        </Link>

        {/* Roadmap: Order Book Sim */}
        <div className="relative rounded-xl bg-[#090e18] border border-slate-800/70 p-6 flex flex-col justify-between opacity-75">
          <div>
            <div className="flex items-start justify-between mb-5">
              <div className="w-11 h-11 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-500">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">
                  <Lock className="w-2.5 h-2.5" />
                  Roadmap
                </Badge>
                <span className="font-mono text-[10px] text-slate-600">SIM-03</span>
              </div>
            </div>

            <h3 className="text-lg font-bold text-slate-300 tracking-tight mb-2">
              Order Book Sim
            </h3>
            <p className="text-xs leading-relaxed text-slate-500 mb-5">
              High-fidelity L2 depth-of-book simulation. Read order flow imbalance, spot liquidity
              walls, and execute institutional block orders with minimal market impact and slippage.
            </p>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-slate-800/60">
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-slate-600">
              Coming Soon • L2 Engine
            </span>
            <Clock className="w-3.5 h-3.5 text-slate-600" />
          </div>
        </div>

        {/* Roadmap: Spread Scalper */}
        <div className="relative rounded-xl bg-[#090e18] border border-slate-800/70 p-6 flex flex-col justify-between opacity-75">
          <div>
            <div className="flex items-start justify-between mb-5">
              <div className="w-11 h-11 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-500">
                <Activity className="w-5 h-5" />
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">
                  <Lock className="w-2.5 h-2.5" />
                  Roadmap
                </Badge>
                <span className="font-mono text-[10px] text-slate-600">SIM-04</span>
              </div>
            </div>

            <h3 className="text-lg font-bold text-slate-300 tracking-tight mb-2">
              Spread Scalper
            </h3>
            <p className="text-xs leading-relaxed text-slate-500 mb-5">
              Rapid-fire two-sided bid/ask quoting under stochastic volatility. Capture bid-ask
              spread while dynamically skewing quotes to manage inventory risk and adverse selection.
            </p>
          </div>

          <div className="flex items-center justify-between pt-3.5 border-t border-slate-800/60">
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-slate-600">
              Coming Soon • Quoting Engine
            </span>
            <Clock className="w-3.5 h-3.5 text-slate-600" />
          </div>
        </div>
      </div>

      {/* Recent Desk Sessions */}
      <Panel accent="none">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
              Recent Desk Sessions
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Local audit log of completed market-making sessions
            </p>
          </div>
          <Badge tone="neutral">{history.length} Recorded</Badge>
        </div>

        {history.length === 0 ? (
          <div className="rounded-lg bg-[#06090f]/80 border border-slate-800/80 py-10 px-6 text-center">
            <p className="text-xs font-mono text-slate-400">
              No completed trading sessions recorded yet.
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Complete a session in Market Making Dice or Cards to populate desk telemetry.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/90 text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Desk</th>
                  <th className="py-2.5 pr-4">Preset</th>
                  <th className="py-2.5 pr-4">Rules</th>
                  <th className="py-2.5 pr-4 text-right">Rounds</th>
                  <th className="py-2.5 pr-4 text-right">+EV Rate</th>
                  <th className="py-2.5 pr-4 text-right">Final Bal</th>
                  <th className="py-2.5 text-right">Net PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                {history.slice(0, 12).map((session) => {
                  const evPct =
                    session.tradesExecuted > 0
                      ? `${Math.round((session.positiveEvTrades / session.tradesExecuted) * 100)}%`
                      : '—';
                  return (
                    <tr key={session.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 pr-4 text-slate-500 whitespace-nowrap">
                        {formatShortDate(session.playedAt)}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <Badge tone={session.mode === 'dice' ? 'emerald' : 'sky'}>
                          {session.mode === 'dice' ? 'Dice' : 'Cards'}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300 uppercase text-[11px]">
                        {session.difficulty}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {session.eventsEnabled && (
                            <span className="rounded bg-violet-500/15 border border-violet-500/25 px-1.5 py-0.5 text-[10px] text-violet-300">
                              Events
                            </span>
                          )}
                          {session.pnlCheckEnabled && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/25 px-1.5 py-0.5 text-[10px] text-amber-300">
                              <ShieldCheck className="w-2.5 h-2.5" />
                              Verify
                            </span>
                          )}
                          {!session.eventsEnabled && !session.pnlCheckEnabled && (
                            <span className="text-[11px] text-slate-600">Standard</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-400">
                        {session.rounds}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">{evPct}</td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">
                        ${session.finalBalance.toFixed(2)}
                      </td>
                      <td
                        className={cn(
                          'py-2.5 text-right font-bold whitespace-nowrap',
                          session.netPnl > 0
                            ? 'text-emerald-400'
                            : session.netPnl < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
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
        )}
      </Panel>
    </div>
  );
}
