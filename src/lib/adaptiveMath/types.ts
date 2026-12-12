export type SkillId = 'add' | 'sub' | 'mul' | 'div';

export type ComboTier = 'Basic' | 'Super' | 'Hyper' | 'Ultra';

export type SpeedTargetPreset = 'standard' | 'fast' | 'quant';

export type CognitiveTag =
  | 'single_digit'
  | 'carry_1'
  | 'carry_2'
  | 'carry_3plus'
  | 'borrow_1'
  | 'borrow_2'
  | 'borrow_zero'
  | 'near_round'
  | 'trailing_zero'
  | 'multi_digit_3plus'
  | 'times_table'
  | 'mul_easy_digit'
  | 'mul_digit_6'
  | 'mul_digit_7'
  | 'mul_digit_8'
  | 'mul_digit_9'
  | 'mul_partial_carry'
  | 'mul_x11'
  | 'mul_x25'
  | 'mul_2x2'
  | 'mul_3x2'
  | 'div_easy_divisor'
  | 'div_hard_1digit'
  | 'div_2digit'
  | 'div_quot_2digit'
  | 'div_quot_3plus'
  | 'div_borrow_heavy';

export interface AdaptiveProblem {
  id: string;
  key: string;
  skill: SkillId;
  a: number;
  b: number;
  answer: number;
  eq: string;
  /** Expected median solve time in seconds from frozen cognitive-load model */
  alpha: number;
  lnAlpha: number;
  /** Monotonic 1.0 - 100.0 level mapped from lnAlpha */
  estimatedLevel: number;
  /** Per-question timeout derived from alpha (~4x alpha, sensibly clamped) */
  timeoutSec: number;
  tags: CognitiveTag[];
  steps: string[];
}

export interface SkillTrackState {
  level: number;
  warmLevel: number;
  enabled: boolean;
  solvedCount: number;
  /** Recent speed percentiles (newest first) for exponentially decayed progression */
  recentPerf: number[];
  lastPlayedAt: string | null;
}

export interface TagStat {
  ratioEma: number;
  abortEma: number;
  attempts: number;
  lastSeenAt: number;
}

export interface ComboState {
  next: number;
  streak: number;
  bestTier: ComboTier;
  bestLength: number;
}

export interface LevelHistoryPoint {
  round: number;
  timestamp: string;
  overallLevel: number;
  add: number;
  sub: number;
  mul: number;
  div: number;
  mentalWorkload: number;
  roundPercentile: number;
}

export interface QuestionAttemptResult {
  problem: AdaptiveProblem;
  timeSec: number;
  ratio: number;
  percentile: number;
  outcome: 'solved' | 'aborted' | 'timeout';
}

export interface RoundOutcomeSummary {
  roundNumber: number;
  status: 'advanced' | 'warming' | 'hold' | 'aborted' | 'timeout';
  comboTierBefore: ComboTier;
  comboTierAfter: ComboTier;
  nextComboLength: number;
  attempts: QuestionAttemptResult[];
  roundPercentile: number;
  masteryThreshold: number;
  workloadGained: number;
  skillDeltas: Record<SkillId, { levelDelta: number; warmDelta: number; newLevel: number; newWarm: number }>;
  abortedAttempt: QuestionAttemptResult | null;
}

export interface AdaptiveProfileState {
  version: number;
  skills: Record<SkillId, SkillTrackState>;
  combos: ComboState;
  tagStats: Partial<Record<CognitiveTag, TagStat>>;
  recentKeys: string[];
  mentalWorkload: number;
  totalRounds: number;
  totalSolved: number;
  speedPreset: SpeedTargetPreset;
  history: LevelHistoryPoint[];
  lastActiveAt: string | null;
}

export const SKILL_META: Record<
  SkillId,
  { label: string; short: string; symbol: string; accent: string; barClass: string }
> = {
  add: {
    label: 'Addition',
    short: 'ADD',
    symbol: '+',
    accent: 'text-sky-400',
    barClass: 'bg-sky-500',
  },
  sub: {
    label: 'Subtraction',
    short: 'SUB',
    symbol: '−',
    accent: 'text-cyan-400',
    barClass: 'bg-cyan-500',
  },
  mul: {
    label: 'Multiplication',
    short: 'MUL',
    symbol: '×',
    accent: 'text-violet-400',
    barClass: 'bg-violet-500',
  },
  div: {
    label: 'Division',
    short: 'DIV',
    symbol: '÷',
    accent: 'text-emerald-400',
    barClass: 'bg-emerald-500',
  },
};

export const TAG_LABELS: Record<CognitiveTag, string> = {
  single_digit: 'Single-Digit Facts',
  carry_1: 'Single Carry',
  carry_2: 'Double Carry',
  carry_3plus: '3+ Carries',
  borrow_1: 'Single Borrow',
  borrow_2: 'Double Borrow',
  borrow_zero: 'Chained Zero Borrows',
  near_round: 'Near-Round Shortcut',
  trailing_zero: 'Trailing Zeros',
  multi_digit_3plus: '3+ Digit Operands',
  times_table: 'Times Table (≤12)',
  mul_easy_digit: 'Easy Factors (0/1/2/5)',
  mul_digit_6: 'Multiply ×6',
  mul_digit_7: 'Multiply ×7',
  mul_digit_8: 'Multiply ×8',
  mul_digit_9: 'Multiply ×9',
  mul_partial_carry: 'Heavy Partial Carries',
  mul_x11: '×11 Shortcut',
  mul_x25: '×25 Shortcut',
  mul_2x2: '2×2 Digit Multiply',
  mul_3x2: '3×2 Digit Multiply',
  div_easy_divisor: 'Easy Divisor (2/4/5/10)',
  div_hard_1digit: 'Hard 1-Digit Divisor (7–9)',
  div_2digit: '2-Digit Divisor',
  div_quot_2digit: '2-Digit Quotient',
  div_quot_3plus: '3+ Digit Quotient',
  div_borrow_heavy: 'Long-Div Borrow Heavy',
};

export const SPEED_PRESETS: Record<
  SpeedTargetPreset,
  { label: string; threshold: number; description: string }
> = {
  standard: {
    label: 'Standard (50th)',
    threshold: 0.5,
    description: 'Beat the reference median (t ≤ α) to climb levels.',
  },
  fast: {
    label: 'Fast (60th)',
    threshold: 0.6,
    description: 'Beat ~0.87× reference median for rapid interview fluency.',
  },
  quant: {
    label: 'Quant Desk (70th)',
    threshold: 0.7,
    description: 'Beat ~0.75× reference median for prop-trading execution speed.',
  },
};
