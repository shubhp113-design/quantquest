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
    <div className="rounded-lg bg-[#06090f] border border-slate-700/90 px-3 py-2 text-xs font-mono shadow-xl">
      <div className="text-slate-400 font-semibold mb-1">{pt.label}</div>
      <div className="text-slate-100">
        Balance: <span className="font-bold text-sky-400">${pt.balance.toFixed(2)}</span>
      </div>
      {pt.round > 0 && (
        <div className="text-slate-400 mt-0.5">
          {pt.action} •{' '}
          <span
            className={
              pt.pnl > 0 ? 'text-emerald-400' : pt.pnl < 0 ? 'text-rose-400' : 'text-slate-400'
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
    <div className="flex items-center justify-between gap-4 py-1.5">
      <div>
        <div className="text-xs font-semibold text-slate-200">{label}</div>
        {sublabel && <div className="text-[11px] text-slate-500 mt-0.5">{sublabel}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer',
          checked
            ? 'bg-emerald-600 border-emerald-500/70'
            : 'bg-slate-800 border-slate-700'
        )}
      >
        <span
          className={cn(
            'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-1'
          )}
        />
      </button>
    </div>
  );
}

export function MarketCardsPage() {
  const { user } = useAuth();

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
        setErrorMsg('ENTER VALID UNITS (>= 1)');
        return;
      }

      const q = quoteRef.current;
      const bal = balanceRef.current;

      if (type === 'buy') {
        if (parsedUnits * q.ask > bal) {
          setErrorMsg('INSUFFICIENT FUNDS — ORDER REJECTED (PASSED)');
          resolveRoundInternal('pass', 0, 'INSUFFICIENT FUNDS');
          return;
        }
      } else if (type === 'sell') {
        if (bal < 0) {
          setErrorMsg('BANKRUPT — SHORT ORDER REJECTED (PASSED)');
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
          accentColor="text-sky-400"
          subtitle="Trade hidden cards valued 2–14 with suit-specific shocks, face cards, and variance spreads"
          badge="SIM-02 • Starting Capital $500"
          badgeTone="sky"
          backTo="/market"
          backLabel="Trading Desk"
        />

        <Panel accent="sky" className="mb-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Left Column */}
            <div className="space-y-6">
              <div>
                <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-slate-500 mb-3">
                  Difficulty Preset
                </div>
                <div className="grid grid-cols-2 gap-2">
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
                          'rounded-lg border px-3.5 py-2.5 text-left transition-all cursor-pointer',
                          active
                            ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                            : 'bg-[#06090f]/70 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        )}
                      >
                        <div className="text-xs font-bold uppercase tracking-wider">{level}</div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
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

              <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
                <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-slate-500 mb-1">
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
                    className="text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-slate-400"
                  >
                    Number of Cards
                  </label>
                  <span className="font-mono text-sm font-bold text-sky-400">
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
                <div className="flex justify-between text-[10px] font-mono text-slate-600 mt-1">
                  <span>1</span>
                  <span>5</span>
                  <span>10</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label
                    htmlFor="cards-slider-rounds"
                    className="text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-slate-400"
                  >
                    Number of Rounds
                  </label>
                  <span className="font-mono text-sm font-bold text-sky-400">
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
                <div className="flex justify-between text-[10px] font-mono text-slate-600 mt-1">
                  <span>5</span>
                  <span>25</span>
                  <span>50</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label
                    htmlFor="cards-slider-time"
                    className="text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-slate-400"
                  >
                    Time to Answer
                  </label>
                  <span className="font-mono text-sm font-bold text-sky-400">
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
                <div className="flex justify-between text-[10px] font-mono text-slate-600 mt-1">
                  <span>3s</span>
                  <span>15s</span>
                  <span>30s</span>
                </div>
              </div>

              <div className="rounded-lg bg-[#06090f]/80 border border-slate-800/80 p-3.5 text-[11px] font-mono text-slate-400 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Card Valuation</span>
                  <span className="text-slate-200 font-semibold">2–10, J=11, Q=12, K=13, A=14</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Standard Card EV</span>
                  <span className="text-slate-200 font-semibold">8.00 / card</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Expected Round Mid</span>
                  <span className="text-sky-400 font-semibold">
                    {(config.cardCount * 8).toFixed(1)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-7 pt-5 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-xs text-slate-500 font-mono">
              Shortcuts in session: <span className="text-slate-300">B</span> Buy •{' '}
              <span className="text-slate-300">S</span> Sell •{' '}
              <span className="text-slate-300">P</span> Pass
            </div>
            <Button
              type="button"
              variant="emerald"
              size="lg"
              className="w-full sm:w-auto px-8"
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
            className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-800/30 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-sky-400" />
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
                Mission Briefing &amp; Card EV Reference
              </span>
            </div>
            {briefingOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {briefingOpen && (
            <div className="px-5 pb-6 pt-2 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs text-slate-400 leading-relaxed">
              <div className="space-y-4">
                <div>
                  <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-200 mb-1.5">
                    Card Values (2–14)
                  </h4>
                  <p className="mb-2">
                    Each card is drawn uniformly across values 2–14 and four suits (Red{' '}
                    <span className="text-rose-400">♥ ♦</span>, Black{' '}
                    <span className="text-slate-200">♣ ♠</span>). Standard single-card EV is{' '}
                    <span className="font-mono text-slate-200">104 / 13 = 8.00</span>.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] text-center">
                    <div className="rounded bg-[#06090f] border border-slate-800 py-1.5 text-slate-300">
                      2–10: Face
                    </div>
                    <div className="rounded bg-[#06090f] border border-slate-800 py-1.5 text-slate-300">
                      J = 11 • Q = 12
                    </div>
                    <div className="rounded bg-[#06090f] border border-slate-800 py-1.5 text-slate-300">
                      K = 13 • A = 14
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-200 mb-1">
                    Market Maker Quote &amp; Valid Orders
                  </h4>
                  <ul className="space-y-1 list-disc pl-4">
                    <li>
                      <strong className="text-rose-400">Bid (X):</strong> Price to Sell (short) at.
                    </li>
                    <li>
                      <strong className="text-emerald-400">Ask (Y):</strong> Price to Buy (long) at.
                    </li>
                    <li>
                      Starting budget is <span className="font-mono text-slate-200">$500</span>.
                      Long trades require <span className="font-mono">Units × Ask ≤ Balance</span>;
                      short trades require non-negative balance.
                    </li>
                    <li>
                      In <strong>Verify PnL Mode</strong>, miscalculating round PnL forfeits round
                      profit and adds a <span className="font-mono text-amber-400">$50</span>{' '}
                      penalty.
                    </li>
                  </ul>
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-200 mb-1.5">
                  Card Market Events (When Enabled)
                </h4>
                <ul className="space-y-1.5 font-mono text-[11px]">
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>Only cards worth 10 or more count</span>
                    <span className="text-sky-400">EV 4.62</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>Only cards worth 7 or less count</span>
                    <span className="text-sky-400">EV 2.08</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>Only even cards count</span>
                    <span className="text-sky-400">EV 4.31</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>Only odd cards count</span>
                    <span className="text-sky-400">EV 3.69</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>
                      Only Red Cards (<span className="text-rose-400">♥ ♦</span>) count
                    </span>
                    <span className="text-sky-400">EV 4.00</span>
                  </li>
                  <li className="flex justify-between gap-2 border-b border-slate-800/60 pb-1">
                    <span>Only Black Cards (♣ ♠) count</span>
                    <span className="text-sky-400">EV 4.00</span>
                  </li>
                  <li className="flex justify-between gap-2">
                    <span>Aces are worth 0 this round</span>
                    <span className="text-sky-400">EV 6.92</span>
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
    return (
      <div className="max-w-6xl mx-auto">
        <PageHeader
          title="MARKET"
          accentWord="CLOSED"
          accentColor={isProfit ? 'text-emerald-400' : 'text-rose-400'}
          subtitle={`Cards Desk • ${config.difficulty.toUpperCase()} (${config.cardCount} cards, ${config.rounds} rounds, ${config.roundDuration}s)`}
          badge={isProfit ? 'Session Profitable' : 'Session Drawdown'}
          badgeTone={isProfit ? 'emerald' : 'rose'}
          backTo="/market"
          backLabel="Trading Desk"
          actions={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setPhase('config')}
              >
                <Settings2 className="w-3.5 h-3.5" />
                Reconfigure
              </Button>
              <Button
                type="button"
                variant="emerald"
                size="md"
                onClick={() => startSession()}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                New Session
              </Button>
            </div>
          }
        />

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <MetricTile
            label="Final Balance"
            value={`$${balance.toFixed(2)}`}
            sublabel={`START $${STARTING_CAPITAL}`}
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
            sublabel={`${summaryStats.executedCount} TRADES (${summaryStats.positiveEvPct}% +EV)`}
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
                ? `${summaryStats.penalties} PENALTIES`
                : `${summaryStats.winningTrades}/${summaryStats.executedCount} GREEN`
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
              <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
                Session Equity Curve
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Mark-to-settlement balance trajectory vs. $500 starting capital
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="text-slate-400">
                Realized Trade PnL:{' '}
                <strong
                  className={
                    summaryStats.totalTradePnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {formatSigned(summaryStats.totalTradePnl)}
                </strong>
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">
                Theoretical EV:{' '}
                <strong className="text-sky-400">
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
                    <stop
                      offset="5%"
                      stopColor={isProfit ? '#38bdf8' : '#f43f5e'}
                      stopOpacity={0.35}
                    />
                    <stop
                      offset="95%"
                      stopColor={isProfit ? '#38bdf8' : '#f43f5e'}
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#1e293b' }}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#1e293b' }}
                  tickFormatter={(v: number) => `$${v}`}
                  domain={['auto', 'auto']}
                />
                <Tooltip content={<EquityTooltip />} />
                <ReferenceLine
                  y={STARTING_CAPITAL}
                  stroke="#475569"
                  strokeDasharray="4 4"
                  label={{
                    value: '$500',
                    position: 'insideTopRight',
                    fill: '#64748b',
                    fontSize: 10,
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="balance"
                  stroke={isProfit ? '#38bdf8' : '#f43f5e'}
                  strokeWidth={2.5}
                  fill="url(#cardsEquityGrad)"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: '#06090f' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        {/* Full Round-by-Round Audit Table */}
        <Panel>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-200">
              Round-by-Round Execution Log
            </h3>
            <Badge tone="neutral">{records.length} Rounds</Badge>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">
                  <th className="py-2.5 pr-3">Rd</th>
                  <th className="py-2.5 pr-3">Quote</th>
                  <th className="py-2.5 pr-3 text-right">Fair EV</th>
                  <th className="py-2.5 pr-3">Action</th>
                  <th className="py-2.5 pr-3 text-right">Settle</th>
                  <th className="py-2.5 pr-3 text-right">Trade PnL</th>
                  {config.pnlCheck && <th className="py-2.5 pr-3 text-center">Verify</th>}
                  <th className="py-2.5 pr-3 text-right">EV Edge</th>
                  <th className="py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                {records.map((r) => (
                  <tr key={r.round} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 pr-3 text-slate-500">
                      #{r.round}
                      {r.eventId !== 'normal' && (
                        <span
                          title={r.eventText}
                          className="ml-1.5 inline-block rounded bg-violet-500/15 border border-violet-500/30 px-1 py-0.2 text-[9px] text-violet-300 uppercase"
                        >
                          EVT
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300 whitespace-nowrap">
                      <span className="text-rose-400">{r.bid}</span>
                      <span className="text-slate-600 mx-1">@</span>
                      <span className="text-emerald-400">{r.ask}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-right text-sky-400">
                      {r.fairValue.toFixed(1)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {r.action === 'pass' ? (
                        <span className="text-slate-500">
                          PASS{r.note ? ` (${r.note})` : ''}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'font-bold',
                            r.action === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                          )}
                        >
                          {r.action.toUpperCase()} {r.units} @ {r.executionPrice}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-200 font-semibold">
                      {r.settlement}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 pr-3 text-right font-bold',
                        r.tradePnl > 0
                          ? 'text-emerald-400'
                          : r.tradePnl < 0
                            ? 'text-rose-400'
                            : 'text-slate-500'
                      )}
                    >
                      {r.action === 'pass' ? '—' : formatSigned(r.tradePnl)}
                    </td>
                    {config.pnlCheck && (
                      <td className="py-2.5 pr-3 text-center">
                        {r.pnlVerified === true ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 inline" />
                        ) : r.pnlVerified === false ? (
                          <span
                            title={`Entered ${r.userReportedPnl ?? 'N/A'}, actual ${r.tradePnl}`}
                            className="inline-flex items-center gap-1 text-rose-400 text-[10px]"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            -$50
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    )}
                    <td
                      className={cn(
                        'py-2.5 pr-3 text-right',
                        r.expectedPnl > 0
                          ? 'text-sky-400'
                          : r.expectedPnl < 0
                            ? 'text-amber-400'
                            : 'text-slate-600'
                      )}
                    >
                      {r.action === 'pass' ? '—' : formatSigned(r.expectedPnl, 1)}
                    </td>
                    <td className="py-2.5 text-right text-slate-200">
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

  // --- ACTIVE TRADING DESK ---
  return (
    <div className="max-w-6xl mx-auto">
      {/* Top HUD Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#0c121e] border border-slate-800/90 px-5 py-3.5">
        <div className="flex items-center gap-4">
          <Link
            to="/market"
            onClick={() => clearAllTimers()}
            className="text-[11px] font-mono uppercase tracking-[0.14em] text-slate-400 hover:text-slate-100 rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 transition-colors"
          >
            ← Desk
          </Link>
          <div className="h-6 w-px bg-slate-800 hidden sm:block" />
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
              Portfolio Balance
            </div>
            {config.showBalance ? (
              <div
                className={cn(
                  'font-mono text-2xl font-black tracking-tight tabular-nums',
                  balance < 0
                    ? 'text-rose-400'
                    : balance > STARTING_CAPITAL
                      ? 'text-emerald-400'
                      : 'text-slate-50'
                )}
              >
                ${balance.toFixed(2)}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 font-mono text-lg font-bold text-slate-500">
                <EyeOff className="w-4 h-4" />
                HIDDEN
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-5">
          <div className="text-right">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
              Round
            </div>
            <div className="font-mono text-xl font-bold tabular-nums">
              <span className="text-sky-400">{round}</span>
              <span className="text-slate-600 mx-1">/</span>
              <span className="text-slate-400">{config.rounds}</span>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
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
        <div className="mb-5 rounded-xl bg-violet-500/10 border border-violet-500/35 px-5 py-3.5 flex items-center justify-center gap-3 text-violet-300 shadow-[0_0_24px_rgba(139,92,246,0.12)]">
          <Zap className="w-4 h-4 text-violet-400 shrink-0" />
          <span className="text-xs sm:text-sm font-bold tracking-wide uppercase">
            Market Event: <span className="text-white">{currentEvent.text}</span>
          </span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 flex flex-col">
          <Panel padded={false} className="relative overflow-hidden flex-1 flex flex-col">
            {/* Timer Bar */}
            <div className="w-full h-1.5 bg-slate-800/90">
              <div
                className={cn(
                  'h-full transition-all duration-100 ease-linear',
                  timerPct < 30
                    ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.6)]'
                    : timerPct < 60
                      ? 'bg-amber-400'
                      : 'bg-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.5)]'
                )}
                style={{ width: `${phase === 'trading' ? timerPct : 0}%` }}
              />
            </div>

            <div className="p-6 flex-1 flex flex-col justify-between">
              {/* Subheader */}
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2">
                  <Spade className="w-4 h-4 text-sky-400" />
                  <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-slate-400">
                    {config.cardCount} Card Hand (2–14)
                  </span>
                  {config.pnlCheck && (
                    <Badge tone="amber" className="ml-1">
                      <ShieldCheck className="w-2.5 h-2.5" />
                      Verify PnL
                    </Badge>
                  )}
                </div>
                <div
                  className={cn(
                    'font-mono text-xs font-bold px-2.5 py-1 rounded-md border tabular-nums',
                    phase !== 'trading'
                      ? 'bg-slate-800/80 border-slate-700 text-slate-400'
                      : timerPct < 30
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                        : timerPct < 60
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-sky-500/10 border-sky-500/30 text-sky-400'
                  )}
                >
                  {phase === 'trading'
                    ? `${timeLeft.toFixed(1)}s`
                    : phase === 'verify_pnl'
                      ? 'VERIFY PNL'
                      : 'SETTLED'}
                </div>
              </div>

              {/* Playing Cards Display */}
              <div className="py-5 flex flex-col items-center justify-center">
                <div className="flex flex-wrap items-center justify-center gap-3.5 mb-5">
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
                          className="relative w-[70px] h-[102px] sm:w-[76px] sm:h-[112px] rounded-xl border-2 border-slate-700/90 flex items-center justify-center select-none shadow-inner overflow-hidden"
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(135deg, rgba(30,41,59,0.65) 0px, rgba(30,41,59,0.65) 7px, rgba(6,9,15,0.95) 7px, rgba(6,9,15,0.95) 14px)',
                          }}
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#06090f]/90 border border-slate-700/80 flex items-center justify-center font-mono text-lg font-black text-slate-500">
                            ?
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={idx}
                        className={cn(
                          'relative w-[70px] h-[102px] sm:w-[76px] sm:h-[112px] rounded-xl border-2 flex flex-col items-center justify-center font-mono transition-all duration-300 select-none',
                          isZeroed
                            ? 'bg-slate-900/50 border-slate-800 opacity-30 scale-95'
                            : isNewlyRevealed
                              ? 'bg-[#121a2a] border-amber-400/85 shadow-[0_0_20px_rgba(245,158,11,0.22)]'
                              : isActiveBoost
                                ? 'bg-emerald-500/10 border-emerald-400 shadow-[0_0_18px_rgba(16,185,129,0.22)]'
                                : 'bg-[#111a2b] border-slate-600/80 shadow-md',
                          red ? 'text-rose-400' : 'text-slate-100'
                        )}
                      >
                        {/* Top-left pip */}
                        <span className="absolute top-1.5 left-2 text-[10px] font-bold leading-none opacity-80">
                          {rank}
                        </span>
                        {/* Center rank + suit */}
                        <span className="text-2xl font-black leading-none">{rank}</span>
                        <span className="text-xl leading-none mt-1">{c.suit}</span>
                        {/* Face card numeric value hint */}
                        {c.value >= 11 && !isZeroed && (
                          <span className="mt-1 rounded bg-slate-950/70 border border-slate-700/70 px-1 text-[9px] font-semibold text-slate-400">
                            {c.value}
                          </span>
                        )}
                        {isZeroed && (
                          <span className="mt-1 rounded bg-slate-950/80 px-1 text-[9px] font-bold text-slate-500">
                            0
                          </span>
                        )}
                        {isNewlyRevealed && !isZeroed && (
                          <span className="absolute -top-2 -right-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[8px] font-bold uppercase text-slate-950">
                            REV
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Settlement Value Readout */}
                <div className="min-h-[36px] flex items-center justify-center">
                  {cardsRevealed ? (
                    <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg bg-[#06090f] border border-slate-800 px-4 py-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
                        Settlement Value
                      </span>
                      <span className="font-mono text-xl font-black text-emerald-400">
                        {settlementSum}
                      </span>
                      {phase === 'settled' && lastFeedback && (
                        <>
                          <span className="text-slate-700">|</span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {lastFeedback.action === 'pass'
                              ? lastFeedback.note ?? 'PASSED'
                              : `${lastFeedback.action.toUpperCase()} ${lastFeedback.units} • `}
                            {lastFeedback.action !== 'pass' && (
                              <strong
                                className={
                                  lastFeedback.appliedDelta >= 0
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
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
                    <span className="text-[11px] font-mono text-slate-600">
                      {cards.filter((c) => !c.hidden).length} visible •{' '}
                      {cards.filter((c) => c.hidden).length} hidden
                    </span>
                  )}
                </div>
              </div>

              {/* Quote & Controls */}
              <div className="pt-6 border-t border-slate-800/80">
                <div className="grid grid-cols-2 gap-4 mb-5">
                  <button
                    type="button"
                    disabled={phase !== 'trading'}
                    onClick={() => submitOrder('sell')}
                    className={cn(
                      'group rounded-xl border p-4 text-center transition-all',
                      phase === 'trading'
                        ? 'bg-rose-500/[0.04] border-rose-500/20 hover:bg-rose-500/10 hover:border-rose-500/50 cursor-pointer active:scale-[0.99]'
                        : 'bg-[#06090f]/50 border-slate-800/80 opacity-60 cursor-not-allowed'
                    )}
                  >
                    <div className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-500 group-hover:text-rose-400 mb-1">
                      BID (Sell At)
                    </div>
                    <div className="font-mono text-4xl sm:text-5xl font-black text-rose-400 tracking-tighter tabular-nums">
                      {quote.bid}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={phase !== 'trading'}
                    onClick={() => submitOrder('buy')}
                    className={cn(
                      'group rounded-xl border p-4 text-center transition-all',
                      phase === 'trading'
                        ? 'bg-emerald-500/[0.04] border-emerald-500/20 hover:bg-emerald-500/10 hover:border-emerald-500/50 cursor-pointer active:scale-[0.99]'
                        : 'bg-[#06090f]/50 border-slate-800/80 opacity-60 cursor-not-allowed'
                    )}
                  >
                    <div className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-500 group-hover:text-emerald-400 mb-1">
                      ASK (Buy At)
                    </div>
                    <div className="font-mono text-4xl sm:text-5xl font-black text-emerald-400 tracking-tighter tabular-nums">
                      {quote.ask}
                    </div>
                  </button>
                </div>

                {phase === 'verify_pnl' && pendingSettlement ? (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-amber-300">
                          <ShieldAlert className="w-4 h-4" />
                          Verify Settlement PnL
                        </div>
                        <p className="text-[11px] font-mono text-slate-300 mt-1">
                          {pendingSettlement.action.toUpperCase()} {pendingSettlement.units} units @{' '}
                          {pendingSettlement.executionPrice} → Settled at{' '}
                          <strong className="text-emerald-300">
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
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                            $
                          </span>
                          <input
                            ref={pnlInputRef}
                            type="number"
                            step="any"
                            value={pnlInput}
                            onChange={(e) => setPnlInput(e.target.value)}
                            placeholder="e.g. -60 or 80"
                            className="w-36 rounded-lg bg-[#06090f] border border-amber-500/50 py-2 pl-7 pr-3 font-mono text-sm font-bold text-white outline-none focus:border-amber-400"
                          />
                        </div>
                        <Button type="submit" variant="primary" size="md">
                          Submit
                        </Button>
                      </form>
                    </div>
                  </div>
                ) : phase === 'settled' && lastFeedback ? (
                  <div
                    className={cn(
                      'rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3',
                      lastFeedback.verified === false
                        ? 'bg-rose-500/10 border-rose-500/40'
                        : lastFeedback.appliedDelta > 0
                          ? 'bg-emerald-500/10 border-emerald-500/35'
                          : lastFeedback.appliedDelta < 0
                            ? 'bg-rose-500/10 border-rose-500/35'
                            : 'bg-slate-900/80 border-slate-800'
                    )}
                  >
                    <div className="text-xs font-mono">
                      {lastFeedback.verified === true && (
                        <span className="text-emerald-400 font-bold">
                          VERIFIED ✓ Exact PnL {lastFeedback.expectedPnlText} credited.
                        </span>
                      )}
                      {lastFeedback.verified === false && (
                        <span className="text-rose-300 font-bold">
                          MISMATCH ✗ Actual trade PnL was {lastFeedback.expectedPnlText} → $50
                          penalty applied ({formatSigned(lastFeedback.appliedDelta)}).
                        </span>
                      )}
                      {lastFeedback.verified === undefined && (
                        <span className="text-slate-300">
                          {lastFeedback.action === 'pass'
                            ? `Round Passed${lastFeedback.note ? ` (${lastFeedback.note})` : ''}.`
                            : `Filled ${lastFeedback.action.toUpperCase()} ${lastFeedback.units} • Realized ${formatSigned(lastFeedback.appliedDelta)}.`}
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={skipWaitToNextRound}
                    >
                      {round >= config.rounds ? 'View Summary' : 'Next Round'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-xl bg-[#06090f]/90 border border-slate-800 p-2.5">
                      <div className="flex items-center justify-between sm:justify-start gap-2.5 rounded-lg bg-[#0c121e] border border-slate-700/80 px-3 py-2">
                        <label
                          htmlFor="cards-units-input"
                          className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-slate-400"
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
                          className="w-16 bg-transparent text-right font-mono text-base font-black text-white outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        {[1, 5, 10, 25].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setUnitsInput(String(preset))}
                            className={cn(
                              'rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer',
                              unitsInput === String(preset)
                                ? 'bg-slate-700 border-slate-500 text-white'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                            )}
                          >
                            {preset}
                          </button>
                        ))}
                        {config.showBalance && maxAffordableBuyUnits > 0 && (
                          <button
                            type="button"
                            onClick={() => setUnitsInput(String(maxAffordableBuyUnits))}
                            className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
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
                          className="rounded-lg bg-rose-500/15 hover:bg-rose-500 text-rose-400 hover:text-white border border-rose-500/40 py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Sell
                        </button>
                        <button
                          type="button"
                          onClick={() => submitOrder('pass')}
                          className="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => submitOrder('buy')}
                          className="rounded-lg bg-emerald-500/15 hover:bg-emerald-500 text-emerald-400 hover:text-white border border-emerald-500/40 py-2.5 font-mono text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Buy
                        </button>
                      </div>
                    </div>

                    <div className="h-4 text-center font-mono text-[11px] font-bold text-rose-400">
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
              <h3 className="text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-slate-400">
                Trading Ledger
              </h3>
              <span className="font-mono text-[10px] text-slate-500">
                {records.length} Filled/Pass
              </span>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {records.length === 0 ? (
                <div className="h-full min-h-[160px] flex items-center justify-center text-center">
                  <p className="text-xs font-mono text-slate-600">
                    Awaiting first settlement...
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#0c121e] text-[10px] font-mono uppercase text-slate-500 border-b border-slate-800">
                    <tr>
                      <th className="pb-2.5">Rd</th>
                      <th className="pb-2.5">Act</th>
                      <th className="pb-2.5 text-right">Set</th>
                      <th className="pb-2.5 text-right">P/L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50 font-mono text-xs">
                    {[...records].reverse().map((r) => (
                      <tr key={r.round} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-2.5 text-slate-500">#{r.round}</td>
                        <td className="py-2.5 font-bold">
                          <span
                            className={
                              r.action === 'buy'
                                ? 'text-emerald-400'
                                : r.action === 'sell'
                                  ? 'text-rose-400'
                                  : 'text-slate-500'
                            }
                          >
                            {r.action === 'pass'
                              ? 'P'
                              : `${r.action === 'buy' ? 'B' : 'S'}×${r.units}`}
                          </span>
                        </td>
                        <td className="py-2.5 text-right text-slate-300">{r.settlement}</td>
                        <td
                          className={cn(
                            'py-2.5 text-right font-bold',
                            r.appliedBalanceDelta > 0
                              ? 'text-emerald-400'
                              : r.appliedBalanceDelta < 0
                                ? 'text-rose-400'
                                : 'text-slate-600'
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
