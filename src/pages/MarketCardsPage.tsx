import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Spade,
  Zap,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  Settings2,
  ShieldCheck,
  ShieldAlert,
  ArrowLeft,
  ArrowRight,
  EyeOff,
  CheckCircle2,
  XCircle,
  BookOpen,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { readLocalJSON, writeLocalJSON, saveGameScore } from '@/lib/storage';
import { Panel, Badge, Button, MetricTile, PageHeader } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';
import { appendMarketSession } from './MarketSuitePage';

const CONFIG_STORAGE_KEY = 'quant_mm_cards_config';
const STARTING_CAPITAL = 500;
const PNL_PENALTY = 50;

type Difficulty = 'easy' | 'medium' | 'hard' | 'custom';
type Phase = 'config' | 'trading' | 'verify_pnl' | 'settled' | 'summary';
type OrderAction = 'buy' | 'sell' | 'pass';
type Suit = '♥' | '♦' | '♣' | '♠';

interface CardsConfig {
  cardCount: number;
  rounds: number;
  roundDuration: number;
  showBalance: boolean;
  eventsEnabled: boolean;
  pnlCheck: boolean;
  difficulty: Difficulty;
}

interface CardEvent {
  id: 'normal' | 'high' | 'low' | 'even' | 'odd' | 'red' | 'black' | 'ace_zero';
  text: string;
  hiddenEV: number;
  func: (val: number, suit: Suit) => number;
}

interface CardItem {
  value: number; // 2..14 (11=J, 12=Q, 13=K, 14=A)
  suit: Suit;
  hidden: boolean;
}

interface Quote {
  bid: number;
  ask: number;
  fairValue: number;
}

interface PendingSettlement {
  action: OrderAction;
  units: number;
  executionPrice: number;
  actualTotal: number;
  tradePnl: number;
  expectedPnl: number;
  isPositiveEv: boolean;
  isOptimalAction: boolean;
  note?: string;
}

interface RoundRecord {
  round: number;
  eventId: CardEvent['id'];
  eventText: string;
  bid: number;
  ask: number;
  fairValue: number;
  action: OrderAction;
  units: number;
  executionPrice: number;
  settlement: number;
  tradePnl: number;
  appliedBalanceDelta: number;
  expectedPnl: number;
  isPositiveEv: boolean;
  isOptimalAction: boolean;
  balanceAfter: number;
  pnlVerified?: boolean;
  userReportedPnl?: number;
  note?: string;
}

const SUITS: readonly Suit[] = ['♥', '♦', '♣', '♠'];

const DEFAULT_CONFIG: CardsConfig = {
  cardCount: 4,
  rounds: 10,
  roundDuration: 10,
  showBalance: true,
  eventsEnabled: false,
  pnlCheck: false,
  difficulty: 'medium',
};

const PRESETS: Record<Exclude<Difficulty, 'custom'>, { cards: number; rounds: number; time: number; events: boolean }> = {
  easy: { cards: 3, rounds: 10, time: 15, events: false },
  medium: { cards: 4, rounds: 10, time: 10, events: false },
  hard: { cards: 5, rounds: 20, time: 5, events: true },
};

const CARD_EVENTS: CardEvent[] = [
  { id: 'normal', text: 'Standard Market Rules', hiddenEV: 8, func: (val) => val },
  {
    id: 'high',
    text: 'Only cards worth 10 or more count',
    hiddenEV: 60 / 13,
    func: (val) => (val >= 10 ? val : 0),
  },
  {
    id: 'low',
    text: 'Only cards worth 7 or less count',
    hiddenEV: 27 / 13,
    func: (val) => (val <= 7 ? val : 0),
  },
  {
    id: 'even',
    text: 'Only even cards count',
    hiddenEV: 56 / 13,
    func: (val) => (val % 2 === 0 ? val : 0),
  },
  {
    id: 'odd',
    text: 'Only odd cards count',
    hiddenEV: 48 / 13,
    func: (val) => (val % 2 !== 0 ? val : 0),
  },
  {
    id: 'red',
    text: 'Only Red Cards (♥ ♦) count',
    hiddenEV: 4,
    func: (val, suit) => (suit === '♥' || suit === '♦' ? val : 0),
  },
  {
    id: 'black',
    text: 'Only Black Cards (♣ ♠) count',
    hiddenEV: 4,
    func: (val, suit) => (suit === '♣' || suit === '♠' ? val : 0),
  },
  {
    id: 'ace_zero',
    text: 'Aces are worth 0 this round',
    hiddenEV: 90 / 13,
    func: (val) => (val === 14 ? 0 : val),
  },
];

function formatCardRank(value: number): string {
  if (value === 11) return 'J';
  if (value === 12) return 'Q';
  if (value === 13) return 'K';
  if (value === 14) return 'A';
  return String(value);
}

function isRedSuit(suit: Suit): boolean {
  return suit === '♥' || suit === '♦';
}

function loadSavedConfig(): CardsConfig {
  const saved = readLocalJSON<Partial<CardsConfig>>(CONFIG_STORAGE_KEY, {});
  const cardCount =
    typeof saved.cardCount === 'number'
      ? Math.min(10, Math.max(1, Math.round(saved.cardCount)))
      : DEFAULT_CONFIG.cardCount;
  const rounds =
    typeof saved.rounds === 'number'
      ? Math.min(50, Math.max(5, Math.round(saved.rounds / 5) * 5))
      : DEFAULT_CONFIG.rounds;
  const roundDuration =
    typeof saved.roundDuration === 'number'
      ? Math.min(30, Math.max(3, Math.round(saved.roundDuration)))
      : DEFAULT_CONFIG.roundDuration;
  const difficulty: Difficulty =
    saved.difficulty === 'easy' ||
    saved.difficulty === 'medium' ||
    saved.difficulty === 'hard' ||
    saved.difficulty === 'custom'
      ? saved.difficulty
      : DEFAULT_CONFIG.difficulty;

  return {
    cardCount,
    rounds,
    roundDuration,
    showBalance: typeof saved.showBalance === 'boolean' ? saved.showBalance : DEFAULT_CONFIG.showBalance,
    eventsEnabled:
      typeof saved.eventsEnabled === 'boolean' ? saved.eventsEnabled : DEFAULT_CONFIG.eventsEnabled,
    pnlCheck: typeof saved.pnlCheck === 'boolean' ? saved.pnlCheck : DEFAULT_CONFIG.pnlCheck,
    difficulty,
  };
}

function formatSigned(val: number, decimals = 0): string {
  const fixed = Math.abs(val).toFixed(decimals);
  if (val > 0) return `+$${fixed}`;
  if (val < 0) return `-$${fixed}`;
  return `$${fixed}`;
}

interface EquityPoint {
  label: string;
  round: number;
  balance: number;
  pnl: number;
  action: string;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: EquityPoint }>;
}

function EquityTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div className="glass-modal rounded-xl px-3 py-2 text-xs font-mono">
      <div className="text-[var(--text-muted)] font-semibold mb-1">{pt.label}</div>
      <div className="text-[var(--text-primary)]">
        Balance:{' '}
        <span className="font-bold text-[var(--tone-sky)]">${pt.balance.toFixed(2)}</span>
      </div>
      {pt.round > 0 && (
        <div className="text-[var(--text-secondary)] mt-0.5">
          {pt.action} •{' '}
          <span
            className={
              pt.pnl > 0
                ? 'text-[var(--tone-emerald)]'
                : pt.pnl < 0
                  ? 'text-[var(--tone-rose)]'
                  : 'text-[var(--text-muted)]'
            }
          >
            {formatSigned(pt.pnl)}
          </span>
        </div>
      )}
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  sublabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  sublabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full min-h-[48px] flex items-center justify-between gap-4 rounded-xl px-2 py-2 text-left hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
    >
      <div>
        <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
        {sublabel && (
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{sublabel}</div>
        )}
      </div>
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors',
          checked
            ? 'bg-emerald-600 border-emerald-500/70'
            : 'bg-[var(--bg-inset)] border-[var(--border-strong)]'
        )}
      >
        <span
          className={cn(
            'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-1'
          )}
        />
      </span>
    </button>
  );
}

export function MarketCardsPage() {
  const { user } = useAuth();
  const { isDark, theme } = useTheme();

  const [config, setConfig] = useState<CardsConfig>(loadSavedConfig);
  const [briefingOpen, setBriefingOpen] = useState(false);

  const [phase, setPhase] = useState<Phase>('config');
  const [balance, setBalance] = useState<number>(STARTING_CAPITAL);
  const [round, setRound] = useState<number>(1);
  const [currentEvent, setCurrentEvent] = useState<CardEvent>(CARD_EVENTS[0]);
  const [cards, setCards] = useState<CardItem[]>([]);
  const [quote, setQuote] = useState<Quote>({ bid: 0, ask: 0, fairValue: 0 });
  const [timeLeft, setTimeLeft] = useState<number>(config.roundDuration);
  const [unitsInput, setUnitsInput] = useState<string>('10');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [pendingSettlement, setPendingSettlement] = useState<PendingSettlement | null>(null);
  const [pnlInput, setPnlInput] = useState<string>('');
  const [lastFeedback, setLastFeedback] = useState<{
    action: OrderAction;
    units: number;
    settlement: number;
    tradePnl: number;
    appliedDelta: number;
    verified?: boolean;
    expectedPnlText?: string;
    note?: string;
  } | null>(null);
  const [records, setRecords] = useState<RoundRecord[]>([]);

  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const advanceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pnlInputRef = useRef<HTMLInputElement | null>(null);
  const sessionSavedRef = useRef<boolean>(false);
  const resolveRoundRef = useRef<(action: OrderAction, units: number, note?: string) => void>(
    () => {}
  );

  const phaseRef = useRef<Phase>(phase);
  const balanceRef = useRef<number>(balance);
  const roundRef = useRef<number>(round);
  const configRef = useRef<CardsConfig>(config);
  const cardsRef = useRef<CardItem[]>(cards);
  const eventRef = useRef<CardEvent>(currentEvent);
  const quoteRef = useRef<Quote>(quote);
  const recordsRef = useRef<RoundRecord[]>(records);

  phaseRef.current = phase;
  balanceRef.current = balance;
  roundRef.current = round;
  configRef.current = config;
  cardsRef.current = cards;
  eventRef.current = currentEvent;
  quoteRef.current = quote;
  recordsRef.current = records;

  const clearAllTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (advanceTimeoutRef.current !== null) {
      clearTimeout(advanceTimeoutRef.current);
      advanceTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  useEffect(() => {
    if (phase === 'verify_pnl') {
      const id = setTimeout(() => {
        pnlInputRef.current?.focus();
      }, 40);
      return () => clearTimeout(id);
    }
  }, [phase]);

  const finishSession = useCallback(
    (finalBal: number, allRecords: RoundRecord[], activeConfig: CardsConfig) => {
      clearAllTimers();
      setPhase('summary');

      if (!sessionSavedRef.current) {
        sessionSavedRef.current = true;
        const netPnl = Number((finalBal - STARTING_CAPITAL).toFixed(2));
        const executed = allRecords.filter((r) => r.action !== 'pass');
        const positiveEv = executed.filter((r) => r.isPositiveEv).length;
        const penalties = allRecords.filter((r) => r.pnlVerified === false).length;

        appendMarketSession({
          id: `cards-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          mode: 'cards',
          difficulty: activeConfig.difficulty,
          startingCapital: STARTING_CAPITAL,
          finalBalance: Number(finalBal.toFixed(2)),
          netPnl,
          rounds: activeConfig.rounds,
          tradesExecuted: executed.length,
          positiveEvTrades: positiveEv,
          eventsEnabled: activeConfig.eventsEnabled,
          pnlCheckEnabled: activeConfig.pnlCheck,
          pnlPenalties: penalties,
          playedAt: new Date().toISOString(),
        });

        void saveGameScore('market-cards', user?.id ?? null, Math.round(netPnl), activeConfig.rounds);
      }
    },
    [clearAllTimers, user]
  );

  const startRound = useCallback(
    (nextRoundNum: number, activeConfig: CardsConfig) => {
      clearAllTimers();

      if (nextRoundNum > activeConfig.rounds) {
        finishSession(balanceRef.current, recordsRef.current, activeConfig);
        return;
      }

      // Market Event selection (exact legacy logic: Math.random() > 0.4)
      let chosenEvent = CARD_EVENTS[0];
      if (activeConfig.eventsEnabled && Math.random() > 0.4) {
        const activeEvents = CARD_EVENTS.slice(1);
        chosenEvent = activeEvents[Math.floor(Math.random() * activeEvents.length)];
      }

      // Card generation (exact legacy logic: values 2..14, random suit, card 0 always visible)
      const generatedCards: CardItem[] = [];
      let visibleSum = 0;
      let hiddenCount = 0;
      for (let i = 0; i < activeConfig.cardCount; i++) {
        const val = Math.floor(Math.random() * 13) + 2;
        const suit = SUITS[Math.floor(Math.random() * 4)];
        const hidden = Math.random() > 0.4 && i > 0;
        generatedCards.push({ value: val, suit, hidden });
        if (!hidden) {
          visibleSum += chosenEvent.func(val, suit);
        } else {
          hiddenCount++;
        }
      }

      const fairValue = visibleSum + hiddenCount * chosenEvent.hiddenEV;
      const noise = Math.random() * 6 - 3;
      const spread = Math.floor(Math.random() * 4) + 2;
      const mid = Math.round(fairValue + noise);
      const bid = Math.max(0, mid - Math.floor(spread / 2));
      const ask = Math.max(bid + 1, mid + Math.ceil(spread / 2));

      setRound(nextRoundNum);
      setCurrentEvent(chosenEvent);
      setCards(generatedCards);
      setQuote({ bid, ask, fairValue });
      setTimeLeft(activeConfig.roundDuration);
      setErrorMsg('');
      setPendingSettlement(null);
      setLastFeedback(null);
      setPnlInput('');
      setPhase('trading');

      roundRef.current = nextRoundNum;
      eventRef.current = chosenEvent;
      cardsRef.current = generatedCards;
      quoteRef.current = { bid, ask, fairValue };
      phaseRef.current = 'trading';

      let remaining = activeConfig.roundDuration;
      timerIntervalRef.current = setInterval(() => {
        remaining = Math.max(0, Number((remaining - 0.1).toFixed(2)));
        setTimeLeft(remaining);
        if (remaining <= 0) {
          if (timerIntervalRef.current !== null) {
            clearInterval(timerIntervalRef.current);
            timerIntervalRef.current = null;
          }
          if (phaseRef.current === 'trading') {
            resolveRoundRef.current('pass', 0, 'TIME EXPIRED');
          }
        }
      }, 100);
    },
    [clearAllTimers, finishSession]
  );

  const finalizeTurn = useCallback(
    (
      settlement: PendingSettlement,
      appliedDelta: number,
      pnlVerified?: boolean,
      userReportedPnl?: number
    ) => {
      const nextBalance = Number((balanceRef.current + appliedDelta).toFixed(2));
      const currentRound = roundRef.current;
      const ev = eventRef.current;
      const q = quoteRef.current;
      const cfg = configRef.current;

      const entry: RoundRecord = {
        round: currentRound,
        eventId: ev.id,
        eventText: ev.text,
        bid: q.bid,
        ask: q.ask,
        fairValue: Number(q.fairValue.toFixed(2)),
        action: settlement.action,
        units: settlement.units,
        executionPrice: settlement.executionPrice,
        settlement: settlement.actualTotal,
        tradePnl: settlement.tradePnl,
        appliedBalanceDelta: appliedDelta,
        expectedPnl: Number(settlement.expectedPnl.toFixed(2)),
        isPositiveEv: settlement.isPositiveEv,
        isOptimalAction: settlement.isOptimalAction,
        balanceAfter: nextBalance,
        pnlVerified,
        userReportedPnl,
        note: settlement.note,
      };

      const updatedRecords = [...recordsRef.current, entry];
      balanceRef.current = nextBalance;
      recordsRef.current = updatedRecords;

      setBalance(nextBalance);
      setRecords(updatedRecords);
      setPendingSettlement(null);
      setPhase('settled');
      phaseRef.current = 'settled';

      setLastFeedback({
        action: settlement.action,
        units: settlement.units,
        settlement: settlement.actualTotal,
        tradePnl: settlement.tradePnl,
        appliedDelta,
        verified: pnlVerified,
        expectedPnlText: formatSigned(settlement.tradePnl),
        note: settlement.note,
      });

      if (advanceTimeoutRef.current !== null) {
        clearTimeout(advanceTimeoutRef.current);
      }
      advanceTimeoutRef.current = setTimeout(() => {
        startRound(currentRound + 1, cfg);
      }, 2500);
    },
    [startRound]
  );

  const resolveRoundInternal = useCallback(
    (action: OrderAction, units: number, note?: string) => {
      if (timerIntervalRef.current !== null) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }

      const ev = eventRef.current;
      const q = quoteRef.current;
      const cfg = configRef.current;
      const actualTotal = cardsRef.current.reduce(
        (sum, c) => sum + ev.func(c.value, c.suit),
        0
      );

      let executionPrice = 0;
      let tradePnl = 0;
      let expectedPnl = 0;
      let isPositiveEv = false;

      if (action === 'buy') {
        executionPrice = q.ask;
        tradePnl = (actualTotal - executionPrice) * units;
        expectedPnl = (q.fairValue - executionPrice) * units;
        isPositiveEv = q.fairValue > executionPrice;
      } else if (action === 'sell') {
        executionPrice = q.bid;
        tradePnl = (executionPrice - actualTotal) * units;
        expectedPnl = (executionPrice - q.fairValue) * units;
        isPositiveEv = q.fairValue < executionPrice;
      }

      const optimalAction: OrderAction =
        q.fairValue > q.ask ? 'buy' : q.fairValue < q.bid ? 'sell' : 'pass';
      const isOptimalAction = action === optimalAction;

      const settlement: PendingSettlement = {
        action,
        units: action === 'pass' ? 0 : units,
        executionPrice,
        actualTotal,
        tradePnl,
        expectedPnl,
        isPositiveEv,
        isOptimalAction,
        note,
      };

      if (cfg.pnlCheck && action !== 'pass') {
        setPendingSettlement(settlement);
        setPnlInput('');
        setPhase('verify_pnl');
        phaseRef.current = 'verify_pnl';
      } else {
        finalizeTurn(settlement, tradePnl);
      }
    },
    [finalizeTurn]
  );

  resolveRoundRef.current = resolveRoundInternal;

  const submitOrder = useCallback(
    (type: OrderAction) => {
      if (phaseRef.current !== 'trading') return;

      if (type === 'pass') {
        setErrorMsg('');
        resolveRoundInternal('pass', 0);
        return;
      }

      const parsedUnits = parseInt(unitsInput, 10);
      if (!Number.isFinite(parsedUnits) || parsedUnits < 1) {
        setErrorMsg('Enter valid units (>= 1)');
        return;
      }

      const q = quoteRef.current;
      const bal = balanceRef.current;

      if (type === 'buy') {
        if (parsedUnits * q.ask > bal) {
          setErrorMsg('Insufficient funds — order rejected (passed)');
          resolveRoundInternal('pass', 0, 'INSUFFICIENT FUNDS');
          return;
        }
      } else if (type === 'sell') {
        if (bal < 0) {
          setErrorMsg('Negative balance — short rejected (passed)');
          resolveRoundInternal('pass', 0, 'BANKRUPT');
          return;
        }
      }

      setErrorMsg('');
      resolveRoundInternal(type, parsedUnits);
    },
    [resolveRoundInternal, unitsInput]
  );

  const handleVerifyPnlSubmit = useCallback(() => {
    if (phaseRef.current !== 'verify_pnl' || !pendingSettlement) return;
    const parsed = parseFloat(pnlInput);
    const actual = pendingSettlement.tradePnl;
    const isCorrect = !Number.isNaN(parsed) && Math.abs(parsed - actual) < 0.1;

    const appliedDelta = isCorrect
      ? actual
      : actual < 0
        ? actual - PNL_PENALTY
        : -PNL_PENALTY;

    finalizeTurn(
      pendingSettlement,
      appliedDelta,
      isCorrect,
      Number.isNaN(parsed) ? undefined : parsed
    );
  }, [finalizeTurn, pendingSettlement, pnlInput]);

  useEffect(() => {
    if (phase !== 'trading') return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        submitOrder('buy');
      } else if (key === 's') {
        e.preventDefault();
        submitOrder('sell');
      } else if (key === 'p') {
        e.preventDefault();
        submitOrder('pass');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, submitOrder]);

  function applyPreset(level: Exclude<Difficulty, 'custom'>) {
    const p = PRESETS[level];
    setConfig((prev) => ({
      ...prev,
      difficulty: level,
      cardCount: p.cards,
      rounds: p.rounds,
      roundDuration: p.time,
      eventsEnabled: p.events,
    }));
  }

  function updateSlider(field: 'cardCount' | 'rounds' | 'roundDuration', value: number) {
    setConfig((prev) => ({
      ...prev,
      [field]: value,
      difficulty: 'custom',
    }));
  }

  function startSession(overrideConfig?: CardsConfig) {
    const activeCfg = overrideConfig ?? config;
    writeLocalJSON(CONFIG_STORAGE_KEY, activeCfg);
    clearAllTimers();
    sessionSavedRef.current = false;
    balanceRef.current = STARTING_CAPITAL;
    recordsRef.current = [];
    configRef.current = activeCfg;

    setBalance(STARTING_CAPITAL);
    setRecords([]);
    setRound(1);
    setErrorMsg('');
    setLastFeedback(null);
    setPendingSettlement(null);
    startRound(1, activeCfg);
  }

  function skipWaitToNextRound() {
    if (phase !== 'settled') return;
    clearAllTimers();
    startRound(round + 1, config);
  }

  const maxAffordableBuyUnits = useMemo(() => {
    if (quote.ask <= 0 || balance <= 0) return 0;
    return Math.min(100, Math.floor(balance / quote.ask));
  }, [balance, quote.ask]);

  const timerPct = Math.max(0, Math.min(100, (timeLeft / config.roundDuration) * 100));
  const cardsRevealed = phase === 'verify_pnl' || phase === 'settled';
  const settlementSum = useMemo(
    () => cards.reduce((sum, c) => sum + currentEvent.func(c.value, c.suit), 0),
    [cards, currentEvent]
  );

  const summaryStats = useMemo(() => {
    const netPnl = balance - STARTING_CAPITAL;
    const executed = records.filter((r) => r.action !== 'pass');
    const winningTrades = executed.filter((r) => r.tradePnl > 0).length;
    const optimalRounds = records.filter((r) => r.isOptimalAction).length;
    const positiveEvTrades = executed.filter((r) => r.isPositiveEv).length;
    const totalExpectedPnl = records.reduce((sum, r) => sum + r.expectedPnl, 0);
    const totalTradePnl = records.reduce((sum, r) => sum + r.tradePnl, 0);
    const verifiedChecks = records.filter((r) => r.pnlVerified !== undefined);
    const passedChecks = verifiedChecks.filter((r) => r.pnlVerified === true).length;
    const penalties = verifiedChecks.length - passedChecks;

    const equityCurve: EquityPoint[] = [
      { label: 'Start', round: 0, balance: STARTING_CAPITAL, pnl: 0, action: 'INIT' },
      ...records.map((r) => ({
        label: `Rd ${r.round}`,
        round: r.round,
        balance: r.balanceAfter,
        pnl: r.appliedBalanceDelta,
        action:
          r.action === 'pass'
            ? 'PASS'
            : `${r.action.toUpperCase()} ${r.units} @ ${r.executionPrice}`,
      })),
    ];

    return {
      netPnl,
      executedCount: executed.length,
      winningTrades,
      optimalPct: records.length > 0 ? Math.round((optimalRounds / records.length) * 100) : 0,
      positiveEvPct:
        executed.length > 0 ? Math.round((positiveEvTrades / executed.length) * 100) : 0,
      totalExpectedPnl,
      totalTradePnl,
      verifiedTotal: verifiedChecks.length,
      passedChecks,
      penalties,
      equityCurve,
    };
  }, [balance, records]);

  // --- CONFIGURATION SCREEN ---
  if (phase === 'config') {
    return (
      <div className="max-w-4xl mx-auto">
        <PageHeader
          title="Market Making"
          accentWord="Cards"
          accentColor="text-[var(--tone-sky)]"
          subtitle="Trade hidden cards valued 2–14 with suit-specific shocks, face cards, and variance spreads"
          badge="Starting Capital $500"
          badgeTone="sky"
          backTo="/market"
          backLabel="Trading Desk"
        />

        <Panel accent="sky" className="mb-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-7 sm:gap-8">
            {/* Left Column */}
            <div className="space-y-6">
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)] mb-3">
                  Difficulty Preset
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['easy', 'medium', 'hard', 'custom'] as const).map((level) => {
                    const active = config.difficulty === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => {
                          if (level === 'custom') {
                            setConfig((prev) => ({ ...prev, difficulty: 'custom' }));
                          } else {
                            applyPreset(level);
                          }
                        }}
                        className={cn(
                          'min-h-[56px] rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer',
                          active
                            ? 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <div className="text-xs font-bold uppercase tracking-wider">{level}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                          {level === 'easy' && '3 cards • 10 rd • 15s'}
                          {level === 'medium' && '4 cards • 10 rd • 10s'}
                          {level === 'hard' && '5 cards • 20 rd • 5s • Events'}
                          {level === 'custom' && 'Manual parameters'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-1">
                <div className="text-xs font-medium text-[var(--text-muted)] mb-1.5">
                  Desk Rules
                </div>
                <ToggleSwitch
                  checked={config.showBalance}
                  onChange={(val) => setConfig((prev) => ({ ...prev, showBalance: val }))}
                  label="Show Balance"
                  sublabel="Turn off to track capital mentally"
                />
                <ToggleSwitch
                  checked={config.eventsEnabled}
                  onChange={(val) =>
                    setConfig((prev) => ({ ...prev, eventsEnabled: val }))
                  }
                  label="Enable Market Events"
                  sublabel="Suit filters, high/low cutoffs, parity & Ace=0"
                />
                <ToggleSwitch
                  checked={config.pnlCheck}
                  onChange={(val) => setConfig((prev) => ({ ...prev, pnlCheck: val }))}
                  label="Verify PnL Mode"
                  sublabel="Report round PnL manually • Wrong = $50 penalty"
                />
              </div>
            </div>

            {/* Right Column: Sliders */}
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label
                    htmlFor="cards-slider-count"
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Number of Cards
                  </label>
                  <span className="font-mono text-sm font-bold text-[var(--tone-sky)]">
                    {config.cardCount}
                  </span>
                </div>
                <input
                  id="cards-slider-count"
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={config.cardCount}
                  onChange={(e) => updateSlider('cardCount', parseInt(e.target.value, 10))}
                  className="w-full terminal-range"
                />
                <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)] mt-1">
                  <span>1</span>
                  <span>5</span>
                  <span>10</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label
                    htmlFor="cards-slider-rounds"
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Number of Rounds
                  </label>
                  <span className="font-mono text-sm font-bold text-[var(--tone-sky)]">
                    {config.rounds}
                  </span>
                </div>
                <input
                  id="cards-slider-rounds"
                  type="range"
                  min={5}
                  max={50}
                  step={5}
                  value={config.rounds}
                  onChange={(e) => updateSlider('rounds', parseInt(e.target.value, 10))}
                  className="w-full terminal-range"
                />
                <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)] mt-1">
                  <span>5</span>
                  <span>25</span>
                  <span>50</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label
                    htmlFor="cards-slider-time"
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Time to Answer
                  </label>
                  <span className="font-mono text-sm font-bold text-[var(--tone-sky)]">
                    {config.roundDuration}s
                  </span>
                </div>
                <input
                  id="cards-slider-time"
                  type="range"
                  min={3}
                  max={30}
                  step={1}
                  value={config.roundDuration}
                  onChange={(e) => updateSlider('roundDuration', parseInt(e.target.value, 10))}
                  className="w-full terminal-range"
                />
                <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)] mt-1">
                  <span>3s</span>
                  <span>15s</span>
                  <span>30s</span>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-3.5 text-xs font-mono text-[var(--text-secondary)] space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Card Valuation</span>
                  <span className="text-[var(--text-primary)] font-semibold text-right">
                    2–10, J=11, Q=12, K=13, A=14
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Standard Card EV</span>
                  <span className="text-[var(--text-primary)] font-semibold">8.00 / card</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Expected Round Mid</span>
                  <span className="text-[var(--tone-sky)] font-semibold">
                    {(config.cardCount * 8).toFixed(1)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-7 pt-5 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="hidden sm:block text-xs text-[var(--text-muted)] font-mono">
              Shortcuts in session: <span className="text-[var(--text-primary)]">B</span> Buy •{' '}
              <span className="text-[var(--text-primary)]">S</span> Sell •{' '}
              <span className="text-[var(--text-primary)]">P</span> Pass
            </div>
            <Button
              type="button"
              variant="emerald"
              size="lg"
              className="w-full sm:w-auto px-8 min-h-[48px]"
              onClick={() => startSession()}
            >
              <Play className="w-4 h-4" />
              Start Trading Session
            </Button>
          </div>
        </Panel>

        {/* Collapsible Mission Briefing */}
        <Panel padded={false} className="overflow-hidden">
          <button
            type="button"
            onClick={() => setBriefingOpen((v) => !v)}
            className="w-full min-h-[52px] px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-[var(--tone-sky)]" />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                Rules &amp; Card EV Reference
              </span>
            </div>
            {briefingOpen ? (
              <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
            )}
          </button>

          {briefingOpen && (
            <div className="px-5 pb-6 pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-6 text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                    Card Values (2–14)
                  </h4>
                  <p className="mb-2">
                    Each card is drawn uniformly across values 2–14 and four suits (Red{' '}
                    <span className="text-[var(--tone-rose)]">♥ ♦</span>, Black{' '}
                    <span className="text-[var(--text-primary)]">♣ ♠</span>). Standard single-card
                    EV is <span className="font-mono text-[var(--text-primary)]">104 / 13 = 8.00</span>.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] text-center">
                    <div className="rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] py-1.5 text-[var(--text-primary)]">
                      2–10: Face
                    </div>
                    <div className="rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] py-1.5 text-[var(--text-primary)]">
                      J = 11 • Q = 12
                    </div>
                    <div className="rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] py-1.5 text-[var(--text-primary)]">
                      K = 13 • A = 14
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-1">
                    Market Maker Quote &amp; Valid Orders
                  </h4>
                  <ul className="space-y-1 list-disc pl-4">
                    <li>
                      <strong className="text-[var(--tone-rose)]">Bid (X):</strong> Price to Sell
                      (short) at.
                    </li>
                    <li>
                      <strong className="text-[var(--tone-emerald)]">Ask (Y):</strong> Price to Buy
                      (long) at.
                    </li>
                    <li>
                      Starting budget is{' '}
                      <span className="font-mono text-[var(--text-primary)]">$500</span>. Long
                      trades require <span className="font-mono">Units × Ask ≤ Balance</span>;
                      short trades require non-negative balance.
                    </li>
                    <li>
                      In <strong>Verify PnL Mode</strong>, miscalculating round PnL forfeits round
                      profit and adds a{' '}
                      <span className="font-mono text-[var(--tone-amber)]">$50</span> penalty.
                    </li>
                  </ul>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                  Card Market Events (When Enabled)
                </h4>
                <ul className="space-y-1.5 font-mono text-xs">
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>Only cards worth 10 or more count</span>
                    <span className="text-[var(--tone-sky)]">EV 4.62</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>Only cards worth 7 or less count</span>
                    <span className="text-[var(--tone-sky)]">EV 2.08</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>Only even cards count</span>
                    <span className="text-[var(--tone-sky)]">EV 4.31</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>Only odd cards count</span>
                    <span className="text-[var(--tone-sky)]">EV 3.69</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>
                      Only Red Cards (<span className="text-[var(--tone-rose)]">♥ ♦</span>) count
                    </span>
                    <span className="text-[var(--tone-sky)]">EV 4.00</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span>Only Black Cards (♣ ♠) count</span>
                    <span className="text-[var(--tone-sky)]">EV 4.00</span>
                  </li>
                  <li className="flex justify-between gap-2">
                    <span>Aces are worth 0 this round</span>
                    <span className="text-[var(--tone-sky)]">EV 6.92</span>
                  </li>
                </ul>
              </div>
            </div>
          )}
        </Panel>
      </div>
    );
  }

  // --- SUMMARY SCREEN ---
  if (phase === 'summary') {
    const isProfit = summaryStats.netPnl >= 0;
    const chartStroke = isProfit
      ? isDark
        ? '#60a5fa'
        : '#0369a1'
      : isDark
        ? '#fb7185'
        : '#be123c';
    const chartGridStroke = isDark ? 'rgba(255, 248, 236, 0.10)' : 'rgba(28, 25, 21, 0.09)';
    const chartRefStroke = isDark ? 'rgba(255, 248, 236, 0.24)' : 'rgba(28, 25, 21, 0.22)';
    const chartTickColor = isDark ? '#938b7e' : '#787268';
    const chartDotStroke =
      theme === 'glass-light'
        ? '#f4f1ea'
        : theme === 'claude-light'
          ? '#faf9f5'
          : theme === 'claude-dark'
            ? '#1a1917'
            : '#161513';
    return (
      <div className="max-w-6xl mx-auto">
        <PageHeader
          title="Market"
          accentWord="Closed"
          accentColor={isProfit ? 'text-[var(--tone-emerald)]' : 'text-[var(--tone-rose)]'}
          subtitle={`Cards Desk • ${config.difficulty.toUpperCase()} (${config.cardCount} cards, ${config.rounds} rounds, ${config.roundDuration}s)`}
          badge={isProfit ? 'Session Profitable' : 'Session Drawdown'}
          badgeTone={isProfit ? 'emerald' : 'rose'}
          backTo="/market"
          backLabel="Trading Desk"
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                onClick={() => setPhase('config')}
              >
                <Settings2 className="w-3.5 h-3.5" />
                Reconfigure
              </Button>
              <Button
                type="button"
                variant="emerald"
                size="md"
                className="min-h-[44px]"
                onClick={() => startSession()}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                New Session
              </Button>
            </div>
          }
        />

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mb-6">
          <MetricTile
            label="Final Balance"
            value={`$${balance.toFixed(2)}`}
            sublabel={`Start $${STARTING_CAPITAL}`}
            tone={balance >= STARTING_CAPITAL ? 'emerald' : 'rose'}
          />
          <MetricTile
            label="Net Session PnL"
            value={formatSigned(summaryStats.netPnl, 2)}
            sublabel={`EV ${formatSigned(summaryStats.totalExpectedPnl, 1)}`}
            tone={summaryStats.netPnl > 0 ? 'emerald' : summaryStats.netPnl < 0 ? 'rose' : 'default'}
          />
          <MetricTile
            label="Optimal EV Decisions"
            value={`${summaryStats.optimalPct}%`}
            sublabel={`${summaryStats.executedCount} trades (${summaryStats.positiveEvPct}% +EV)`}
            tone={summaryStats.optimalPct >= 65 ? 'sky' : 'amber'}
          />
          <MetricTile
            label={config.pnlCheck ? 'PnL Verification' : 'Trade Win Rate'}
            value={
              config.pnlCheck
                ? summaryStats.verifiedTotal > 0
                  ? `${summaryStats.passedChecks}/${summaryStats.verifiedTotal}`
                  : '—'
                : summaryStats.executedCount > 0
                  ? `${Math.round((summaryStats.winningTrades / summaryStats.executedCount) * 100)}%`
                  : '—'
            }
            sublabel={
              config.pnlCheck
                ? `${summaryStats.penalties} penalties`
                : `${summaryStats.winningTrades}/${summaryStats.executedCount} green`
            }
            tone={
              config.pnlCheck
                ? summaryStats.penalties === 0
                  ? 'emerald'
                  : 'rose'
                : 'violet'
            }
          />
        </div>

        {/* Recharts Equity Curve */}
        <Panel accent={isProfit ? 'sky' : 'rose'} className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                Session Equity Curve
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Mark-to-settlement balance trajectory vs. $500 starting capital
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="text-[var(--text-secondary)]">
                Realized Trade PnL:{' '}
                <strong
                  className={
                    summaryStats.totalTradePnl >= 0
                      ? 'text-[var(--tone-emerald)]'
                      : 'text-[var(--tone-rose)]'
                  }
                >
                  {formatSigned(summaryStats.totalTradePnl)}
                </strong>
              </span>
              <span className="text-[var(--border-strong)] hidden sm:inline">|</span>
              <span className="text-[var(--text-secondary)]">
                Theoretical EV:{' '}
                <strong className="text-[var(--tone-sky)]">
                  {formatSigned(summaryStats.totalExpectedPnl, 1)}
                </strong>
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={summaryStats.equityCurve}
                margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="cardsEquityGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chartStroke} stopOpacity={0.32} />
                    <stop offset="95%" stopColor={chartStroke} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke={chartTickColor}
                  tick={{
                    fill: chartTickColor,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono Variable, JetBrains Mono, monospace',
                  }}
                  tickLine={false}
                  axisLine={{ stroke: chartGridStroke }}
                />
                <YAxis
                  stroke={chartTickColor}
                  tick={{
                    fill: chartTickColor,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono Variable, JetBrains Mono, monospace',
                  }}
                  tickLine={false}
                  axisLine={{ stroke: chartGridStroke }}
                  tickFormatter={(v: number) => `$${v}`}
                  domain={['auto', 'auto']}
                />
                <Tooltip content={<EquityTooltip />} />
                <ReferenceLine
                  y={STARTING_CAPITAL}
                  stroke={chartRefStroke}
                  strokeDasharray="4 4"
                  label={{
                    value: '$500',
                    position: 'insideTopRight',
                    fill: chartTickColor,
                    fontSize: 10,
                    fontFamily: 'JetBrains Mono Variable, JetBrains Mono, monospace',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="balance"
                  stroke={chartStroke}
                  strokeWidth={2.5}
                  fill="url(#cardsEquityGrad)"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: chartDotStroke }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        {/* Full Round-by-Round Audit Log */}
        <Panel>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
              Round-by-Round Execution Log
            </h3>
            <Badge tone="neutral">{records.length} Rounds</Badge>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-2.5">
            {records.map((r) => (
              <div
                key={r.round}
                className="glass-surface rounded-xl p-3.5 space-y-2.5 font-mono text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[var(--text-muted)] font-semibold">#{r.round}</span>
                    {r.eventId !== 'normal' && (
                      <span
                        title={r.eventText}
                        className="rounded-md bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-1.5 py-0.5 text-[10px] text-[var(--tone-violet)] uppercase"
                      >
                        EVT
                      </span>
                    )}
                    {r.action === 'pass' ? (
                      <span className="text-[var(--text-muted)] truncate">
                        PASS{r.note ? ` (${r.note})` : ''}
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'font-bold',
                          r.action === 'buy'
                            ? 'text-[var(--tone-emerald)]'
                            : 'text-[var(--tone-rose)]'
                        )}
                      >
                        {r.action.toUpperCase()} {r.units} @ {r.executionPrice}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      'font-bold shrink-0',
                      r.tradePnl > 0
                        ? 'text-[var(--tone-emerald)]'
                        : r.tradePnl < 0
                          ? 'text-[var(--tone-rose)]'
                          : 'text-[var(--text-muted)]'
                    )}
                  >
                    {r.action === 'pass' ? '—' : formatSigned(r.tradePnl)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-2.5 py-2">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Quote</div>
                    <div className="font-semibold">
                      <span className="text-[var(--tone-rose)]">{r.bid}</span>
                      <span className="text-[var(--text-muted)] mx-0.5">@</span>
                      <span className="text-[var(--tone-emerald)]">{r.ask}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">EV / Set</div>
                    <div className="text-[var(--text-primary)] font-semibold">
                      <span className="text-[var(--tone-sky)]">{r.fairValue.toFixed(1)}</span>
                      <span className="text-[var(--text-muted)] mx-1">/</span>
                      <span>{r.settlement}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-[var(--text-muted)]">Balance</div>
                    <div className="text-[var(--text-primary)] font-semibold">
                      ${r.balanceAfter.toFixed(2)}
                    </div>
                  </div>
                </div>

                {(r.action !== 'pass' || (config.pnlCheck && r.pnlVerified !== undefined)) && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">
                      EV Edge:{' '}
                      <strong
                        className={
                          r.expectedPnl > 0
                            ? 'text-[var(--tone-sky)]'
                            : r.expectedPnl < 0
                              ? 'text-[var(--tone-amber)]'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        {r.action === 'pass' ? '—' : formatSigned(r.expectedPnl, 1)}
                      </strong>
                    </span>
                    {config.pnlCheck && r.pnlVerified !== undefined && (
                      <span>
                        {r.pnlVerified ? (
                          <span className="inline-flex items-center gap-1 text-[var(--tone-emerald)]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--tone-rose)]">
                            <XCircle className="w-3.5 h-3.5" />
                            Penalty -$50
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3 font-medium">Rd</th>
                  <th className="py-2.5 pr-3 font-medium">Quote</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Fair EV</th>
                  <th className="py-2.5 pr-3 font-medium">Action</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Settle</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Trade PnL</th>
                  {config.pnlCheck && <th className="py-2.5 pr-3 text-center font-medium">Verify</th>}
                  <th className="py-2.5 pr-3 text-right font-medium">EV Edge</th>
                  <th className="py-2.5 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-xs">
                {records.map((r) => (
                  <tr key={r.round} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                    <td className="py-2.5 pr-3 text-[var(--text-muted)]">
                      #{r.round}
                      {r.eventId !== 'normal' && (
                        <span
                          title={r.eventText}
                          className="ml-1.5 inline-block rounded bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-1 py-0.2 text-[9px] text-[var(--tone-violet)] uppercase"
                        >
                          EVT
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="text-[var(--tone-rose)]">{r.bid}</span>
                      <span className="text-[var(--text-muted)] mx-1">@</span>
                      <span className="text-[var(--tone-emerald)]">{r.ask}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-right text-[var(--tone-sky)]">
                      {r.fairValue.toFixed(1)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {r.action === 'pass' ? (
                        <span className="text-[var(--text-muted)]">
                          PASS{r.note ? ` (${r.note})` : ''}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'font-bold',
                            r.action === 'buy'
                              ? 'text-[var(--tone-emerald)]'
                              : 'text-[var(--tone-rose)]'
                          )}
                        >
                          {r.action.toUpperCase()} {r.units} @ {r.executionPrice}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-[var(--text-primary)] font-semibold">
                      {r.settlement}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 pr-3 text-right font-bold',
                        r.tradePnl > 0
                          ? 'text-[var(--tone-emerald)]'
                          : r.tradePnl < 0
                            ? 'text-[var(--tone-rose)]'
                            : 'text-[var(--text-muted)]'
                      )}
                    >
                      {r.action === 'pass' ? '—' : formatSigned(r.tradePnl)}
                    </td>
                    {config.pnlCheck && (
                      <td className="py-2.5 pr-3 text-center">
                        {r.pnlVerified === true ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--tone-emerald)] inline" />
                        ) : r.pnlVerified === false ? (
                          <span
                            title={`Entered ${r.userReportedPnl ?? 'N/A'}, actual ${r.tradePnl}`}
                            className="inline-flex items-center gap-1 text-[var(--tone-rose)] text-[10px]"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            -$50
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    )}
                    <td
                      className={cn(
                        'py-2.5 pr-3 text-right',
                        r.expectedPnl > 0
                          ? 'text-[var(--tone-sky)]'
                          : r.expectedPnl < 0
                            ? 'text-[var(--tone-amber)]'
                            : 'text-[var(--text-muted)]'
                      )}
                    >
                      {r.action === 'pass' ? '—' : formatSigned(r.expectedPnl, 1)}
                    </td>
                    <td className="py-2.5 text-right text-[var(--text-primary)]">
                      ${r.balanceAfter.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    );
  }

  const compactCards = cards.length > 4;

  // --- ACTIVE TRADING DESK ---
  return (
    <div className="max-w-6xl mx-auto">
      {/* Top HUD Bar */}
      <div className="mb-4 sm:mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3 sm:px-5 sm:py-3.5">
        <div className="flex items-center gap-3 sm:gap-4">
          <Link
            to="/market"
            onClick={() => clearAllTimers()}
            className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Desk
          </Link>
          <div className="h-6 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div>
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Portfolio Balance
            </div>
            {config.showBalance ? (
              <div
                className={cn(
                  'font-mono text-xl sm:text-2xl font-bold tracking-tight tabular-nums',
                  balance < 0
                    ? 'text-[var(--tone-rose)]'
                    : balance > STARTING_CAPITAL
                      ? 'text-[var(--tone-emerald)]'
                      : 'text-[var(--text-primary)]'
                )}
              >
                ${balance.toFixed(2)}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 font-mono text-base sm:text-lg font-bold text-[var(--text-muted)]">
                <EyeOff className="w-4 h-4" />
                Hidden
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 sm:gap-5">
          <div className="text-right">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Round</div>
            <div className="font-mono text-lg sm:text-xl font-bold tabular-nums">
              <span className="text-[var(--tone-sky)]">{round}</span>
              <span className="text-[var(--text-muted)] mx-1">/</span>
              <span className="text-[var(--text-secondary)]">{config.rounds}</span>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="md"
            className="min-h-[44px]"
            onClick={() => {
              clearAllTimers();
              setPhase('config');
            }}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Config
          </Button>
        </div>
      </div>

      {/* Market Event Banner */}
      {currentEvent.id !== 'normal' && (
        <div className="mb-4 sm:mb-5 rounded-2xl bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-4 sm:px-5 py-3 flex items-center justify-center gap-2.5 text-[var(--tone-violet)]">
          <Zap className="w-4 h-4 shrink-0" />
          <span className="text-xs sm:text-sm font-semibold">
            Market Event:{' '}
            <span className="text-[var(--text-primary)]">{currentEvent.text}</span>
          </span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 flex flex-col">
          <Panel padded={false} className="relative overflow-hidden flex-1 flex flex-col">
            {/* Timer Bar */}
            <div className="w-full h-1.5 bg-[var(--bg-inset)]">
              <div
                className={cn(
                  'h-full transition-all duration-100 ease-linear',
                  timerPct < 30
                    ? 'bg-rose-500'
                    : timerPct < 60
                      ? 'bg-amber-500'
                      : 'bg-sky-500'
                )}
                style={{ width: `${phase === 'trading' ? timerPct : 0}%` }}
              />
            </div>

            <div className="p-4 sm:p-6 flex-1 flex flex-col justify-between">
              {/* Subheader */}
              <div className="flex items-center justify-between gap-2 mb-4 sm:mb-6">
                <div className="flex items-center gap-2 min-w-0">
                  <Spade className="w-4 h-4 text-[var(--tone-sky)] shrink-0" />
                  <span className="text-xs font-mono text-[var(--text-secondary)] truncate">
                    {config.cardCount} Card Hand (2–14)
                  </span>
                  {config.pnlCheck && (
                    <Badge tone="amber" className="ml-1 shrink-0">
                      <ShieldCheck className="w-2.5 h-2.5" />
                      Verify PnL
                    </Badge>
                  )}
                </div>
                <div
                  className={cn(
                    'font-mono text-xs font-bold px-2.5 py-1 rounded-lg border tabular-nums shrink-0',
                    phase !== 'trading'
                      ? 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                      : timerPct < 30
                        ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]'
                        : timerPct < 60
                          ? 'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]'
                          : 'bg-[var(--tone-sky-soft)] border-[var(--tone-sky-border)] text-[var(--tone-sky)]'
                  )}
                >
                  {phase === 'trading'
                    ? `${timeLeft.toFixed(1)}s`
                    : phase === 'verify_pnl'
                      ? 'Verify PnL'
                      : 'Settled'}
                </div>
              </div>

              {/* Playing Cards Display */}
              <div className="py-4 sm:py-5 flex flex-col items-center justify-center">
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-center mb-5',
                    compactCards ? 'gap-1.5 sm:gap-3' : 'gap-2 sm:gap-3.5'
                  )}
                >
                  {cards.map((c, idx) => {
                    const isHiddenNow = c.hidden && !cardsRevealed;
                    const effectiveVal = currentEvent.func(c.value, c.suit);
                    const isZeroed = !isHiddenNow && effectiveVal === 0;
                    const isActiveBoost =
                      !isHiddenNow && !isZeroed && currentEvent.id !== 'normal';
                    const isNewlyRevealed = c.hidden && cardsRevealed;
                    const red = isRedSuit(c.suit);
                    const rank = formatCardRank(c.value);

                    if (isHiddenNow) {
                      return (
                        <div
                          key={idx}
                          aria-label="Hidden card"
                          className={cn(
                            'relative glass-elevated rounded-2xl border-2 border-[var(--border-strong)] p-1.5 flex items-center justify-center select-none overflow-hidden',
                            compactCards
                              ? 'w-[54px] h-[80px] sm:w-[70px] sm:h-[102px]'
                              : 'w-[68px] h-[98px] sm:w-[76px] sm:h-[112px]'
                          )}
                        >
                          <div
                            className="w-full h-full rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
                            style={{
                              backgroundColor: 'var(--bg-inset)',
                              backgroundImage:
                                'repeating-linear-gradient(135deg, var(--accent-soft) 0px, var(--accent-soft) 5px, transparent 5px, transparent 10px)',
                            }}
                          >
                            <div
                              className={cn(
                                'rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center font-mono font-bold text-[var(--text-secondary)] shadow-sm',
                                compactCards ? 'w-7 h-7 text-sm sm:w-8 sm:h-8 sm:text-base' : 'w-8 h-8 sm:w-9 sm:h-9 text-base sm:text-lg'
                              )}
                            >
                              ?
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={idx}
                        aria-label={`${rank} of ${c.suit}`}
                        className={cn(
                          'relative rounded-2xl flex flex-col items-center justify-center font-mono transition-all duration-300 select-none',
                          compactCards
                            ? 'w-[54px] h-[80px] sm:w-[70px] sm:h-[102px]'
                            : 'w-[68px] h-[98px] sm:w-[76px] sm:h-[112px]',
                          isZeroed
                            ? 'bg-[var(--bg-inset)] border-2 border-[var(--border-subtle)] opacity-45 scale-95'
                            : isNewlyRevealed
                              ? 'bg-[#faf7ef] border-2 border-amber-500 ring-2 ring-amber-500/25 shadow-md'
                              : isActiveBoost
                                ? 'bg-[#faf7ef] border-2 border-emerald-500 ring-2 ring-emerald-500/20 shadow-md'
                                : 'bg-[#faf7ef] border border-stone-300/95 shadow-[0_6px_16px_-6px_rgba(0,0,0,0.28)]',
                          isZeroed
                            ? red
                              ? 'text-[var(--tone-rose)]'
                              : 'text-[var(--text-muted)]'
                            : red
                              ? 'text-rose-600'
                              : 'text-stone-900'
                        )}
                      >
                        {/* Top-left pip */}
                        <span
                          className={cn(
                            'absolute top-1.5 left-1.5 sm:left-2 font-bold leading-none opacity-80',
                            compactCards ? 'text-[9px] sm:text-[10px]' : 'text-[10px]'
                          )}
                        >
                          {rank}
                        </span>
                        {/* Center rank + suit */}
                        <span
                          className={cn(
                            'font-black leading-none',
                            compactCards ? 'text-lg sm:text-2xl' : 'text-2xl'
                          )}
                        >
                          {rank}
                        </span>
                        <span
                          className={cn(
                            'leading-none mt-1',
                            compactCards ? 'text-base sm:text-xl' : 'text-xl'
                          )}
                        >
                          {c.suit}
                        </span>
                        {/* Face card numeric value hint */}
                        {c.value >= 11 && !isZeroed && (
                          <span className="mt-1 rounded bg-stone-900/10 border border-stone-900/15 px-1 text-[9px] font-semibold text-stone-700">
                            {c.value}
                          </span>
                        )}
                        {isZeroed && (
                          <span className="mt-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-1 text-[9px] font-bold text-[var(--text-muted)]">
                            0
                          </span>
                        )}
                        {isNewlyRevealed && !isZeroed && (
                          <span className="absolute -top-2 -right-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[8px] font-bold uppercase text-stone-950 shadow-sm">
                            REV
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Settlement Value Readout */}
                <div className="min-h-[38px] flex items-center justify-center">
                  {cardsRevealed ? (
                    <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-1.5">
                      <span className="text-[11px] font-mono text-[var(--text-muted)]">
                        Settlement Value
                      </span>
                      <span className="font-mono text-xl font-black text-[var(--tone-emerald)]">
                        {settlementSum}
                      </span>
                      {phase === 'settled' && lastFeedback && (
                        <>
                          <span className="text-[var(--border-strong)]">|</span>
                          <span className="text-xs font-mono text-[var(--text-secondary)]">
                            {lastFeedback.action === 'pass'
                              ? lastFeedback.note ?? 'PASSED'
                              : `${lastFeedback.action.toUpperCase()} ${lastFeedback.units} • `}
                            {lastFeedback.action !== 'pass' && (
                              <strong
                                className={
                                  lastFeedback.appliedDelta >= 0
                                    ? 'text-[var(--tone-emerald)]'
                                    : 'text-[var(--tone-rose)]'
                                }
                              >
                                {formatSigned(lastFeedback.appliedDelta)}
                              </strong>
                            )}
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      {cards.filter((c) => !c.hidden).length} visible •{' '}
                      {cards.filter((c) => c.hidden).length} hidden
                    </span>
                  )}
                </div>
              </div>

              {/* Quote & Controls */}
              <div className="pt-5 sm:pt-6 border-t border-[var(--border-subtle)]">
                <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-4 sm:mb-5">
                  <button
                    type="button"
                    disabled={phase !== 'trading'}
                    onClick={() => submitOrder('sell')}
                    className={cn(
                      'group rounded-2xl border p-3.5 sm:p-4 min-h-[84px] text-center transition-all',
                      phase === 'trading'
                        ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] hover:brightness-110 cursor-pointer active:scale-[0.99]'
                        : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] opacity-60 cursor-not-allowed'
                    )}
                  >
                    <div className="text-[11px] font-mono font-semibold text-[var(--text-secondary)] group-hover:text-[var(--tone-rose)] mb-1">
                      BID (Sell At)
                    </div>
                    <div className="font-mono text-3xl sm:text-5xl font-black text-[var(--tone-rose)] tracking-tighter tabular-nums">
                      {quote.bid}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={phase !== 'trading'}
                    onClick={() => submitOrder('buy')}
                    className={cn(
                      'group rounded-2xl border p-3.5 sm:p-4 min-h-[84px] text-center transition-all',
                      phase === 'trading'
                        ? 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] hover:brightness-110 cursor-pointer active:scale-[0.99]'
                        : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] opacity-60 cursor-not-allowed'
                    )}
                  >
                    <div className="text-[11px] font-mono font-semibold text-[var(--text-secondary)] group-hover:text-[var(--tone-emerald)] mb-1">
                      ASK (Buy At)
                    </div>
                    <div className="font-mono text-3xl sm:text-5xl font-black text-[var(--tone-emerald)] tracking-tighter tabular-nums">
                      {quote.ask}
                    </div>
                  </button>
                </div>

                {phase === 'verify_pnl' && pendingSettlement ? (
                  <div className="rounded-2xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] p-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-bold text-[var(--tone-amber)]">
                          <ShieldAlert className="w-4 h-4" />
                          Verify Settlement PnL
                        </div>
                        <p className="text-xs font-mono text-[var(--text-secondary)] mt-1">
                          {pendingSettlement.action.toUpperCase()} {pendingSettlement.units} units @{' '}
                          {pendingSettlement.executionPrice} → Settled at{' '}
                          <strong className="text-[var(--tone-emerald)]">
                            {pendingSettlement.actualTotal}
                          </strong>
                        </p>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleVerifyPnlSubmit();
                        }}
                        className="flex items-center gap-2"
                      >
                        <div className="relative flex-1 sm:flex-none">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-[var(--text-muted)]">
                            $
                          </span>
                          <input
                            ref={pnlInputRef}
                            type="number"
                            step="any"
                            value={pnlInput}
                            onChange={(e) => setPnlInput(e.target.value)}
                            placeholder="e.g. -60 or 80"
                            className="glass-input w-full sm:w-40 min-h-[44px] rounded-xl py-2 pl-7 pr-3 font-mono text-base sm:text-sm font-bold outline-none"
                          />
                        </div>
                        <Button type="submit" variant="primary" size="lg" className="min-h-[44px]">
                          Submit
                        </Button>
                      </form>
                    </div>
                  </div>
                ) : phase === 'settled' && lastFeedback ? (
                  <div
                    className={cn(
                      'rounded-2xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3',
                      lastFeedback.verified === false
                        ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
                        : lastFeedback.appliedDelta > 0
                          ? 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)]'
                          : lastFeedback.appliedDelta < 0
                            ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)]'
                    )}
                  >
                    <div className="text-xs font-mono">
                      {lastFeedback.verified === true && (
                        <span className="text-[var(--tone-emerald)] font-bold">
                          VERIFIED ✓ Exact PnL {lastFeedback.expectedPnlText} credited.
                        </span>
                      )}
                      {lastFeedback.verified === false && (
                        <span className="text-[var(--tone-rose)] font-bold">
                          MISMATCH ✗ Actual trade PnL was {lastFeedback.expectedPnlText} → $50
                          penalty applied ({formatSigned(lastFeedback.appliedDelta)}).
                        </span>
                      )}
                      {lastFeedback.verified === undefined && (
                        <span className="text-[var(--text-primary)]">
                          {lastFeedback.action === 'pass'
                            ? `Round Passed${lastFeedback.note ? ` (${lastFeedback.note})` : ''}.`
                            : `Filled ${lastFeedback.action.toUpperCase()} ${lastFeedback.units} • Realized ${formatSigned(lastFeedback.appliedDelta)}.`}
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      className="min-h-[44px]"
                      onClick={skipWaitToNextRound}
                    >
                      {round >= config.rounds ? 'View Summary' : 'Next Round'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-2.5 sm:p-3">
                      <div className="flex items-center justify-between sm:justify-start gap-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3.5 min-h-[44px]">
                        <label
                          htmlFor="cards-units-input"
                          className="text-xs font-mono font-semibold text-[var(--text-muted)]"
                        >
                          Units
                        </label>
                        <input
                          id="cards-units-input"
                          type="number"
                          min={1}
                          max={100}
                          value={unitsInput}
                          onChange={(e) => setUnitsInput(e.target.value)}
                          className="w-20 bg-transparent text-right font-mono text-base font-bold text-[var(--text-primary)] outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[1, 5, 10, 25].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setUnitsInput(String(preset))}
                            className={cn(
                              'min-h-[44px] min-w-[44px] rounded-xl border px-3 font-mono text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center',
                              unitsInput === String(preset)
                                ? 'bg-[var(--accent)] border-[var(--accent-border)] text-[var(--accent-fg)]'
                                : 'glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                            )}
                          >
                            {preset}
                          </button>
                        ))}
                        {config.showBalance && maxAffordableBuyUnits > 0 && (
                          <button
                            type="button"
                            onClick={() => setUnitsInput(String(maxAffordableBuyUnits))}
                            className="min-h-[44px] rounded-xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-soft)] px-3 font-mono text-xs font-semibold text-[var(--tone-emerald)] hover:brightness-110 cursor-pointer flex items-center justify-center"
                            title="Max affordable long units"
                          >
                            Max ({maxAffordableBuyUnits})
                          </button>
                        )}
                      </div>

                      <div className="flex-1 grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => submitOrder('sell')}
                          className="min-h-[44px] rounded-xl bg-[var(--tone-rose-soft)] hover:bg-rose-600 text-[var(--tone-rose)] hover:text-white border border-[var(--tone-rose-border)] py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Sell
                        </button>
                        <button
                          type="button"
                          onClick={() => submitOrder('pass')}
                          className="min-h-[44px] rounded-xl glass-pill hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-strong)] py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => submitOrder('buy')}
                          className="min-h-[44px] rounded-xl bg-[var(--tone-emerald-soft)] hover:bg-emerald-600 text-[var(--tone-emerald)] hover:text-white border border-[var(--tone-emerald-border)] py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Buy
                        </button>
                      </div>
                    </div>

                    <div className="min-h-[18px] text-center font-mono text-xs font-semibold text-[var(--tone-rose)]">
                      {errorMsg}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Panel>
        </div>

        {/* Trading Ledger */}
        <div className="lg:col-span-4 flex flex-col">
          <Panel className="flex-1 flex flex-col max-h-[560px]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                Trading Ledger
              </h3>
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {records.length} Filled/Pass
              </span>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {records.length === 0 ? (
                <div className="h-full min-h-[140px] flex items-center justify-center text-center">
                  <p className="text-xs font-mono text-[var(--text-muted)]">
                    Awaiting first settlement...
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[11px] font-mono text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="pb-2.5 font-medium">Rd</th>
                      <th className="pb-2.5 font-medium">Act</th>
                      <th className="pb-2.5 text-right font-medium">Set</th>
                      <th className="pb-2.5 text-right font-medium">P/L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-xs">
                    {[...records].reverse().map((r) => (
                      <tr key={r.round} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                        <td className="py-2.5 text-[var(--text-muted)]">#{r.round}</td>
                        <td className="py-2.5 font-bold">
                          <span
                            className={
                              r.action === 'buy'
                                ? 'text-[var(--tone-emerald)]'
                                : r.action === 'sell'
                                  ? 'text-[var(--tone-rose)]'
                                  : 'text-[var(--text-muted)]'
                            }
                          >
                            {r.action === 'pass'
                              ? 'P'
                              : `${r.action === 'buy' ? 'B' : 'S'}×${r.units}`}
                          </span>
                        </td>
                        <td className="py-2.5 text-right text-[var(--text-primary)]">
                          {r.settlement}
                        </td>
                        <td
                          className={cn(
                            'py-2.5 text-right font-bold',
                            r.appliedBalanceDelta > 0
                              ? 'text-[var(--tone-emerald)]'
                              : r.appliedBalanceDelta < 0
                                ? 'text-[var(--tone-rose)]'
                                : 'text-[var(--text-muted)]'
                          )}
                        >
                          {r.appliedBalanceDelta === 0
                            ? '—'
                            : formatSigned(r.appliedBalanceDelta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
