import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import {
  computeSpeedPercentile,
  evaluateAdvancedProblem,
  evaluateProblem,
  getSpeedAdjective,
  type AdvancedKind,
} from './model';
import {
  ALL_SKILLS,
  SPEED_PRESETS,
  type AdaptiveProblem,
  type AdaptiveProfileState,
  type CognitiveTag,
  type ComboTier,
  type QuestionAttemptResult,
  type RoundOutcomeSummary,
  type SkillDelta,
  type SkillId,
  type SpeedTargetPreset,
  type TagStat,
} from './types';

export const ADAPTIVE_STORAGE_KEY = 'qq_adaptive_math_v2';

const DECAY_RATE = 0.65;
const AGGRESSION = 0.95;
const TAG_EMA_ALPHA = 0.25;
const SESSION_COOLDOWN_MS = 30 * 60 * 1000; // 30-min gap triggers fresh session & warm-up dip
const UNLOCK_THRESHOLD_LEVEL = 4.0;
export const LOOKAHEAD_QUEUE_SIZE = 35;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function randInt(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

/** Exact MathTrainer.ai combo tier thresholds from live client Yu() */
export function getComboTier(length: number): ComboTier {
  if (length >= 14) return 'Ultra';
  if (length >= 12) return 'Hyper';
  if (length >= 10) return 'Super';
  return 'Basic';
}

export function computeWarmStart(level: number): number {
  if (level <= 2.5) return 1.0;
  const dip = clamp(level * 0.1, 1.5, 8.0);
  return Number(clamp(level - dip, 1.0, level).toFixed(2));
}

export function createDefaultProfile(startingLevel = 1.0): AdaptiveProfileState {
  const lvl = clamp(startingLevel, 1.0, 95.0);
  const unlockAll = lvl >= UNLOCK_THRESHOLD_LEVEL;
  const warm = lvl > 2 ? computeWarmStart(lvl) : lvl;

  const makeSkill = (unlocked: boolean) => ({
    level: unlocked ? lvl : 1.0,
    warmLevel: unlocked ? warm : 1.0,
    sessionInitial: unlocked ? lvl : 1.0,
    unlocked,
    enabled: true,
    solvedCount: 0,
    recentPerf: [],
    lastPlayedAt: null,
  });

  return {
    version: 2,
    sessionId: 1,
    skills: {
      add: makeSkill(true),
      sub: makeSkill(unlockAll),
      mul: makeSkill(unlockAll),
      div: makeSkill(unlockAll),
      advanced: makeSkill(unlockAll),
    },
    combos: {
      next: 3,
      streak: 0,
      bestTier: 'Basic',
      bestLength: 3,
      longestToday: 0,
    },
    tagStats: {},
    recentKeys: [],
    activityLog: [],
    dailyGoalSec: 100,
    mentalWorkload: 0,
    totalRounds: 0,
    totalSolved: 0,
    speedPreset: 'standard',
    touchKeypad: false,
    flipKeypad: false,
    history: [],
    lastActiveAt: null,
    updatedAt: 0,
  };
}

export function normalizeAdaptiveProfile(
  saved: Partial<AdaptiveProfileState> | null | undefined
): AdaptiveProfileState {
  if (!saved || !saved.skills) {
    return createDefaultProfile(1.0);
  }

  const now = Date.now();
  const lastActive = saved.lastActiveAt ? new Date(saved.lastActiveAt).getTime() : 0;
  const isNewSession = lastActive > 0 && now - lastActive > SESSION_COOLDOWN_MS;
  const base = createDefaultProfile(1.0);
  const skills: AdaptiveProfileState['skills'] = { ...base.skills };

  for (const s of ALL_SKILLS) {
    const src = saved.skills[s];
    if (src) {
      const level = clamp(Number(src.level) || 1.0, 1.0, 100.0);
      const warmLevel = isNewSession
        ? computeWarmStart(level)
        : clamp(Number(src.warmLevel) || level, 1.0, level);
      skills[s] = {
        level,
        warmLevel,
        sessionInitial: isNewSession ? level : clamp(Number(src.sessionInitial) || level, 1.0, 100.0),
        unlocked: s === 'add' ? true : Boolean(src.unlocked),
        enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
        solvedCount: Number(src.solvedCount) || 0,
        recentPerf: Array.isArray(src.recentPerf) ? src.recentPerf.slice(0, 12) : [],
        lastPlayedAt: src.lastPlayedAt ?? null,
      };
    }
  }

  return {
    version: 2,
    sessionId: isNewSession ? (Number(saved.sessionId) || 1) + 1 : Number(saved.sessionId) || 1,
    skills,
    combos: {
      next: clamp(Number(saved.combos?.next) || 3, 3, 15),
      streak: Number(saved.combos?.streak) || 0,
      bestTier: saved.combos?.bestTier ?? 'Basic',
      bestLength: Number(saved.combos?.bestLength) || 3,
      longestToday: Number(saved.combos?.longestToday) || 0,
    },
    tagStats: saved.tagStats ?? {},
    recentKeys: Array.isArray(saved.recentKeys) ? saved.recentKeys.slice(-50) : [],
    activityLog: Array.isArray(saved.activityLog) ? saved.activityLog.slice(-500) : [],
    dailyGoalSec: clamp(Number(saved.dailyGoalSec) || 100, 30, 1800),
    mentalWorkload: Number(saved.mentalWorkload) || 0,
    totalRounds: Number(saved.totalRounds) || 0,
    totalSolved: Number(saved.totalSolved) || 0,
    speedPreset: saved.speedPreset ?? 'standard',
    touchKeypad: Boolean(saved.touchKeypad),
    flipKeypad: Boolean(saved.flipKeypad),
    history: Array.isArray(saved.history) ? saved.history.slice(-80) : [],
    lastActiveAt: saved.lastActiveAt ?? null,
    updatedAt: Number(saved.updatedAt) || (lastActive > 0 ? lastActive : 0),
  };
}

export function loadAdaptiveProfile(storageKey = ADAPTIVE_STORAGE_KEY): AdaptiveProfileState {
  const saved = readLocalJSON<AdaptiveProfileState | null>(storageKey, null);
  return normalizeAdaptiveProfile(saved);
}

export function saveAdaptiveProfile(
  profile: AdaptiveProfileState,
  storageKey = ADAPTIVE_STORAGE_KEY
): void {
  writeLocalJSON(storageKey, profile);
}

/** Active skills are unlocked AND enabled; always falls back to 'add' */
export function getActiveSkills(profile: AdaptiveProfileState): SkillId[] {
  const active = ALL_SKILLS.filter((s) => profile.skills[s].unlocked && profile.skills[s].enabled);
  return active.length > 0 ? active : ['add'];
}

/** Overall Skill Level = average across all 5 skill categories (mirrors MathTrainer.ai FAQ) */
export function computeOverallSkillLevel(profile: AdaptiveProfileState): number {
  const sum = ALL_SKILLS.reduce((acc, s) => acc + profile.skills[s].level, 0);
  return sum / ALL_SKILLS.length;
}

export function computeOverallWarmLevel(profile: AdaptiveProfileState): number {
  const sum = ALL_SKILLS.reduce((acc, s) => acc + profile.skills[s].warmLevel, 0);
  return sum / ALL_SKILLS.length;
}

export function computeOverallWarmRatio(profile: AdaptiveProfileState): number {
  const active = getActiveSkills(profile);
  const ratios = active.map((s) => {
    const sk = profile.skills[s];
    return sk.level > 0 ? clamp(sk.warmLevel / sk.level, 0, 1) : 1;
  });
  return ratios.reduce((a, b) => a + b, 0) / ratios.length;
}

export function computeWindowStats(
  profile: AdaptiveProfileState,
  window: 'today' | 'week' | 'month' | 'all'
): { questions: number; workload: number } {
  if (window === 'all') {
    return { questions: profile.totalSolved, workload: Math.round(profile.mentalWorkload) };
  }
  const now = new Date();
  let cutoffMs = 0;
  if (window === 'today') {
    cutoffMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  } else if (window === 'week') {
    cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  } else {
    cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  }

  let questions = 0;
  let workload = 0;
  for (const item of profile.activityLog) {
    if (item.epoch * 1000 >= cutoffMs) {
      questions += item.questions;
      workload += item.workload;
    }
  }
  return { questions, workload: Math.round(workload) };
}

function randomWithDigits(digits: number): number {
  if (digits <= 1) return randInt(1, 9);
  const lo = Math.pow(10, digits - 1);
  const hi = Math.pow(10, digits) - 1;
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sampleArithmeticCandidate(
  skill: Exclude<SkillId, 'advanced'>,
  targetLevel: number
): AdaptiveProblem {
  const j = clamp(targetLevel + (Math.random() - 0.5) * 12, 1, 100);

  if (skill === 'add') {
    let a = 1;
    let b = 1;
    if (j < 6) {
      // Early facts matching MathTrainer Lv 1-5 (doubles, +1, +2, single digits)
      if (Math.random() < 0.35) {
        a = randInt(1, 7);
        b = a;
      } else {
        a = randInt(1, 7);
        b = randInt(1, 4);
      }
    } else if (j < 14) {
      a = randInt(2, 9);
      b = randInt(2, 9);
    } else if (j < 24) {
      a = randInt(10, 89);
      b = randInt(2, 9);
    } else if (j < 38) {
      a = randInt(12, 98);
      b = randInt(12, 98);
    } else if (j < 52) {
      a = randInt(110, 989);
      b = randInt(15, 99);
    } else if (j < 66) {
      a = randInt(120, 989);
      b = randInt(120, 989);
    } else if (j < 78) {
      a = randomWithDigits(4);
      b = randomWithDigits(Math.random() < 0.4 ? 3 : 4);
    } else if (j < 88) {
      const d = randInt(5, 6);
      a = randomWithDigits(d);
      b = randomWithDigits(d);
    } else if (j < 95) {
      const d = randInt(7, 8);
      a = randomWithDigits(d);
      b = randomWithDigits(d);
    } else {
      const d = randInt(9, 10);
      a = randomWithDigits(d);
      b = randomWithDigits(d);
    }
    return evaluateProblem('add', a, b);
  }

  if (skill === 'sub') {
    let a = 3;
    let b = 1;
    if (j < 8) {
      b = randInt(1, 8);
      a = b + randInt(1, Math.min(4, 9 - b + 1));
    } else if (j < 16) {
      b = randInt(2, 9);
      a = b + randInt(1, 9);
    } else if (j < 26) {
      b = randInt(3, 9);
      a = randInt(15, 95);
    } else if (j < 40) {
      b = randInt(12, 85);
      a = randInt(b + 5, 99);
    } else if (j < 54) {
      b = randInt(18, 99);
      a = randInt(120, 950);
    } else if (j < 68) {
      b = randInt(115, 790);
      a = randInt(b + 45, 999);
      if (Math.random() < 0.28) {
        a = randInt(2, 9) * 100 + randInt(0, 7);
        b = randInt(115, a - 15);
      }
    } else if (j < 80) {
      b = randInt(1100, 6999);
      a = randInt(b + 200, 9999);
      if (Math.random() < 0.35) {
        a = randInt(4, 9) * 1000 + randInt(1, 9);
        b = randInt(1150, a - 200);
      }
    } else if (j < 90) {
      const d = randInt(5, 7);
      const lo = Math.pow(10, d - 1);
      const hi = Math.pow(10, d) - 1;
      a = randInt(Math.floor(lo * 3), hi);
      b = randInt(lo, a - lo);
    } else {
      const d = randInt(8, 10);
      const lo = Math.pow(10, d - 1);
      const hi = Math.pow(10, d) - 1;
      a = randInt(Math.floor(lo * 3), hi);
      b = randInt(lo, a - lo);
    }
    return evaluateProblem('sub', a, b);
  }

  if (skill === 'mul') {
    let a = 2;
    let b = 3;
    if (j < 14) {
      a = randInt(2, 9);
      b = randInt(2, 6);
    } else if (j < 26) {
      a = randInt(3, 12);
      b = randInt(3, 12);
    } else if (j < 40) {
      a = randInt(11, 49);
      b = randInt(3, 9);
    } else if (j < 54) {
      a = randInt(21, 99);
      b = randInt(3, 9);
    } else if (j < 66) {
      a = randInt(105, 499);
      b = randInt(3, 9);
    } else if (j < 80) {
      a = randInt(12, 96);
      b = randInt(12, 69);
    } else if (j < 90) {
      a = randInt(24, 99);
      b = randInt(24, 99);
    } else {
      // Up to 3x2 multiplication
      a = randInt(112, 989);
      b = randInt(13, 98);
    }
    return evaluateProblem('mul', a, b);
  }

  // Division: up to 6x2 division
  let divisor = 2;
  let quotient = 4;
  if (j < 15) {
    divisor = [2, 3, 4, 5, 10][randInt(0, 4)];
    quotient = randInt(2, 9);
  } else if (j < 28) {
    divisor = randInt(3, 9);
    quotient = randInt(3, 12);
  } else if (j < 44) {
    divisor = randInt(3, 9);
    quotient = randInt(12, 89);
  } else if (j < 58) {
    divisor = randInt(4, 9);
    quotient = randInt(105, 499);
  } else if (j < 72) {
    divisor = randInt(11, 29);
    quotient = randInt(12, 79);
  } else if (j < 85) {
    divisor = randInt(13, 69);
    quotient = randInt(25, 299);
  } else {
    divisor = randInt(14, 98);
    quotient = randInt(400, 6999);
  }
  return evaluateProblem('div', divisor * quotient, divisor);
}

function sampleAdvancedCandidate(targetLevel: number): AdaptiveProblem {
  const j = clamp(targetLevel + (Math.random() - 0.5) * 14, 1, 100);
  const kinds: AdvancedKind[] =
    j < 25
      ? ['square', 'sqrt', 'power', 'percent']
      : j < 60
        ? ['square', 'sqrt', 'cube', 'percent', 'power', 'compound']
        : ['square', 'sqrt', 'cube', 'percent', 'compound'];

  const kind = kinds[randInt(0, kinds.length - 1)];

  if (kind === 'square') {
    const n =
      j < 20
        ? randInt(2, 12)
        : j < 45
          ? randInt(13, 29)
          : j < 75
            ? randInt(25, 79)
            : randInt(65, 145);
    return evaluateAdvancedProblem('square', n, 2);
  }

  if (kind === 'sqrt') {
    const root =
      j < 22 ? randInt(2, 12) : j < 52 ? randInt(13, 35) : j < 80 ? randInt(31, 69) : randInt(65, 99);
    return evaluateAdvancedProblem('sqrt', root, 2);
  }

  if (kind === 'cube') {
    const n = j < 35 ? randInt(2, 6) : j < 68 ? randInt(6, 12) : randInt(11, 21);
    return evaluateAdvancedProblem('cube', n, 3);
  }

  if (kind === 'percent') {
    if (j < 30) {
      const pct = [10, 20, 25, 50][randInt(0, 3)];
      const base = pct === 25 ? randInt(2, 24) * 4 : randInt(2, 30) * 10;
      return evaluateAdvancedProblem('percent', pct, base);
    }
    if (j < 65) {
      const pct = [5, 15, 30, 40, 60, 75, 80][randInt(0, 6)];
      const base = pct === 75 ? randInt(4, 40) * 4 : randInt(4, 45) * 20;
      return evaluateAdvancedProblem('percent', pct, base);
    }
    const pct = [12, 16, 18, 24, 35, 45, 65, 85][randInt(0, 7)];
    const base = randInt(5, 35) * 25;
    // ensure integer result
    const exactBase = (pct * base) % 100 === 0 ? base : randInt(2, 25) * 100;
    return evaluateAdvancedProblem('percent', pct, exactBase);
  }

  if (kind === 'power') {
    if (j < 35) {
      return evaluateAdvancedProblem('power', 2, randInt(3, 8));
    }
    const base = [2, 3, 4, 5][randInt(0, 3)];
    const exp = base === 2 ? randInt(7, 12) : base === 3 ? randInt(3, 6) : randInt(3, 5);
    return evaluateAdvancedProblem('power', base, exp);
  }

  // compound
  const a = j < 45 ? randInt(4, 12) : j < 75 ? randInt(11, 29) : randInt(21, 69);
  const b = j < 45 ? randInt(3, 9) : j < 75 ? randInt(4, 12) : randInt(11, 29);
  return evaluateAdvancedProblem('compound', a, b);
}

function sampleCandidate(skill: SkillId, targetLevel: number): AdaptiveProblem {
  return skill === 'advanced'
    ? sampleAdvancedCandidate(targetLevel)
    : sampleArithmeticCandidate(skill, targetLevel);
}

function computeTagQuality(
  problem: AdaptiveProblem,
  tagStats: Partial<Record<CognitiveTag, TagStat>>,
  recentKeys: string[]
): number {
  let weaknessSignal = 0.25;
  if (problem.tags.length > 0) {
    let total = 0;
    for (const tag of problem.tags) {
      const stat = tagStats[tag];
      if (!stat || stat.attempts === 0) {
        total += 0.3;
      } else {
        const slowness = clamp((stat.ratioEma - 0.88) * 0.75, 0, 1);
        const abortPenalty = clamp(stat.abortEma * 1.6, 0, 1);
        total += clamp(0.15 + slowness * 0.65 + abortPenalty * 0.55, 0, 1);
      }
    }
    weaknessSignal = total / problem.tags.length;
  }

  let recencyPenalty = 0;
  if (recentKeys.includes(problem.key)) {
    recencyPenalty = 0.85;
  } else if (recentKeys.slice(-8).some((k) => k.startsWith(`${problem.skill}:${problem.a}:`))) {
    recencyPenalty = 0.25;
  }

  return clamp(weaknessSignal - recencyPenalty, 0, 1);
}

/**
 * Builds a MathTrainer.ai-style lookahead queue (~35 ranked problems) using:
 * score(q) = 0.6 * target_match(q, warm_level) + 0.4 * quality(q)
 */
export function buildLookaheadQueue(
  profile: AdaptiveProfileState,
  count = LOOKAHEAD_QUEUE_SIZE
): AdaptiveProblem[] {
  const activeSkills = getActiveSkills(profile);
  const queue: AdaptiveProblem[] = [];
  const usedKeys = new Set<string>();

  const avgActiveLevel =
    activeSkills.reduce((acc, s) => acc + profile.skills[s].level, 0) / activeSkills.length;

  const skillWeights = activeSkills.map((s) => {
    const sk = profile.skills[s];
    const warmingBoost = sk.warmLevel < sk.level - 0.25 ? 1.35 : 1.0;
    const lagBoost = sk.level < avgActiveLevel - 1.5 ? 1.3 : 1.0;
    return { skill: s, weight: warmingBoost * lagBoost };
  });
  const totalWeight = skillWeights.reduce((acc, item) => acc + item.weight, 0);

  const pickSkill = (slotIdx: number): SkillId => {
    if (slotIdx < activeSkills.length) {
      return activeSkills[(slotIdx + profile.totalRounds) % activeSkills.length];
    }
    let r = Math.random() * totalWeight;
    for (const item of skillWeights) {
      r -= item.weight;
      if (r <= 0) return item.skill;
    }
    return activeSkills[0];
  };

  for (let i = 0; i < count; i++) {
    const skill = pickSkill(i);
    const warmLevel = profile.skills[skill].warmLevel;
    // Gentle ascending ramp along the 35-item lookahead queue (mirrors live MathTrainer queue)
    const slotTarget = clamp(warmLevel + (i / Math.max(1, count - 1)) * 2.5, 1, 100);
    const sigma = 4.2;

    let bestProblem: AdaptiveProblem | null = null;
    let bestScore = -Infinity;

    for (let c = 0; c < 42; c++) {
      const candidate = sampleCandidate(skill, slotTarget);
      if (usedKeys.has(candidate.key)) continue;

      const diff = candidate.estimatedLevel - slotTarget;
      const targetMatch = Math.exp(-(diff * diff) / (2 * sigma * sigma));
      const quality = computeTagQuality(candidate, profile.tagStats, profile.recentKeys);
      const totalScore = 0.6 * targetMatch + 0.4 * quality;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestProblem = candidate;
      }
    }

    if (!bestProblem) {
      bestProblem = sampleCandidate(skill, slotTarget);
    }

    usedKeys.add(bestProblem.key);
    queue.push(bestProblem);
  }

  return queue;
}

function updateTagStats(
  existing: Partial<Record<CognitiveTag, TagStat>>,
  attempt: QuestionAttemptResult
): Partial<Record<CognitiveTag, TagStat>> {
  const next: Partial<Record<CognitiveTag, TagStat>> = { ...existing };
  const isAbort = attempt.outcome !== 'solved';
  const clampedRatio = clamp(attempt.ratio, 0.2, 4.0);
  const now = Date.now();

  for (const tag of attempt.problem.tags) {
    const prev = next[tag];
    if (!prev) {
      next[tag] = {
        ratioEma: isAbort ? Math.max(1.8, clampedRatio) : clampedRatio,
        abortEma: isAbort ? 1.0 : 0.0,
        attempts: 1,
        lastSeenAt: now,
      };
    } else {
      next[tag] = {
        ratioEma: Number(
          (
            (1 - TAG_EMA_ALPHA) * prev.ratioEma +
            TAG_EMA_ALPHA * (isAbort ? Math.max(1.8, clampedRatio) : clampedRatio)
          ).toFixed(3)
        ),
        abortEma: Number(
          ((1 - TAG_EMA_ALPHA) * prev.abortEma + TAG_EMA_ALPHA * (isAbort ? 1 : 0)).toFixed(3)
        ),
        attempts: prev.attempts + 1,
        lastSeenAt: now,
      };
    }
  }
  return next;
}

/**
 * Exact MathTrainer.ai round resolution:
 * - Every solved question BEFORE an abort/timeout STILL credits Mental Workload,
 *   Skill Level advancement (if solved above mastery speed), and Combo card!
 * - Aborting / timing out resets `combos.next = 3` and reveals the step-by-step mental math tip.
 * - Completing a round above mastery speed grows `combos.next` (+1/+2/+3 up to 15) through
 *   Basic (3-9) -> Super (10-11) -> Hyper (12-13) -> Ultra (14+).
 * - Reaching Lv 4 in a skill automatically unlocks the next track in sequence (+ -> - -> * -> ÷ -> x²).
 */
export function applyRoundOutcome(
  profile: AdaptiveProfileState,
  attempts: QuestionAttemptResult[]
): { nextProfile: AdaptiveProfileState; summary: RoundOutcomeSummary } {
  const nowIso = new Date().toISOString();
  const nowEpoch = Math.round(Date.now() / 1000);
  const masteryThreshold = SPEED_PRESETS[profile.speedPreset].threshold;

  let tagStats = { ...profile.tagStats };
  const newKeys: string[] = [];
  let workloadGained = 0;

  for (const att of attempts) {
    tagStats = updateTagStats(tagStats, att);
    newKeys.push(att.problem.key);
    if (att.outcome === 'solved') {
      workloadGained += att.problem.alpha;
    }
  }

  const abortedAttempt = attempts.find((a) => a.outcome !== 'solved') ?? null;
  const solvedAttempts = attempts.filter((a) => a.outcome === 'solved');
  const solvedCount = solvedAttempts.length;

  const roundPercentile =
    solvedCount > 0
      ? solvedAttempts.reduce((acc, a) => acc + a.percentile, 0) / solvedCount
      : 0;
  const speedAdjective = getSpeedAdjective(roundPercentile);

  const nextSkills: AdaptiveProfileState['skills'] = {
    add: { ...profile.skills.add, recentPerf: [...profile.skills.add.recentPerf] },
    sub: { ...profile.skills.sub, recentPerf: [...profile.skills.sub.recentPerf] },
    mul: { ...profile.skills.mul, recentPerf: [...profile.skills.mul.recentPerf] },
    div: { ...profile.skills.div, recentPerf: [...profile.skills.div.recentPerf] },
    advanced: { ...profile.skills.advanced, recentPerf: [...profile.skills.advanced.recentPerf] },
  };

  const skillDeltas: Record<SkillId, SkillDelta> = {
    add: {
      levelDelta: 0,
      warmDelta: 0,
      sessionGain: Math.floor(nextSkills.add.level) - Math.floor(nextSkills.add.sessionInitial),
      newLevel: nextSkills.add.level,
      newWarm: nextSkills.add.warmLevel,
      unlockedNow: false,
    },
    sub: {
      levelDelta: 0,
      warmDelta: 0,
      sessionGain: Math.floor(nextSkills.sub.level) - Math.floor(nextSkills.sub.sessionInitial),
      newLevel: nextSkills.sub.level,
      newWarm: nextSkills.sub.warmLevel,
      unlockedNow: false,
    },
    mul: {
      levelDelta: 0,
      warmDelta: 0,
      sessionGain: Math.floor(nextSkills.mul.level) - Math.floor(nextSkills.mul.sessionInitial),
      newLevel: nextSkills.mul.level,
      newWarm: nextSkills.mul.warmLevel,
      unlockedNow: false,
    },
    div: {
      levelDelta: 0,
      warmDelta: 0,
      sessionGain: Math.floor(nextSkills.div.level) - Math.floor(nextSkills.div.sessionInitial),
      newLevel: nextSkills.div.level,
      newWarm: nextSkills.div.warmLevel,
      unlockedNow: false,
    },
    advanced: {
      levelDelta: 0,
      warmDelta: 0,
      sessionGain:
        Math.floor(nextSkills.advanced.level) - Math.floor(nextSkills.advanced.sessionInitial),
      newLevel: nextSkills.advanced.level,
      newWarm: nextSkills.advanced.warmLevel,
      unlockedNow: false,
    },
  };

  const bySkill = new Map<SkillId, QuestionAttemptResult[]>();
  for (const att of solvedAttempts) {
    nextSkills[att.problem.skill].solvedCount += 1;
    nextSkills[att.problem.skill].lastPlayedAt = nowIso;
    const list = bySkill.get(att.problem.skill) ?? [];
    list.push(att);
    bySkill.set(att.problem.skill, list);
  }

  let anyLevelRaised = false;
  let anyWarmRaised = false;

  // Apply per-skill progression for all solved questions (even if user aborted later in the round!)
  for (const [skill, list] of bySkill.entries()) {
    const sk = nextSkills[skill];
    const skillAvgPct = list.reduce((acc, a) => acc + a.percentile, 0) / list.length;

    if (skillAvgPct < masteryThreshold) continue;

    // Exponentially decayed recent speed performance (decay_rate = 0.65)
    sk.recentPerf = [skillAvgPct, ...sk.recentPerf].slice(0, 12);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let idx = 0; idx < sk.recentPerf.length; idx++) {
      const w = Math.pow(DECAY_RATE, idx);
      weightedSum += sk.recentPerf[idx] * w;
      weightTotal += w;
    }
    const decayedPerf = weightTotal > 0 ? weightedSum / weightTotal : skillAvgPct;

    // Step scales with surplus above threshold, solved count in skill, and AGGRESSION (0.95)
    const surplus = Math.max(0.05, decayedPerf - masteryThreshold + 0.14);
    const volumeScale = 1 + Math.min(list.length - 1, 8) * 0.22;
    // Early-level fast ramp (Lv 1 -> Lv 4 in ~1 fast round, matching live MathTrainer.ai Addition 1 -> 4.26!)
    const earlyRamp = sk.level < 8 ? 1.85 : 1.0;
    const baseStep = AGGRESSION * (0.55 + surplus * 2.3) * volumeScale * earlyRamp;

    const prevLevel = sk.level;
    const prevWarm = sk.warmLevel;

    if (sk.warmLevel < sk.level - 0.01) {
      const warmStep = baseStep * 1.75;
      const proposedWarm = prevWarm + warmStep;
      if (proposedWarm >= prevLevel) {
        const overflow = (proposedWarm - prevLevel) * 0.6;
        sk.level = Number(clamp(prevLevel + overflow, 1, 100).toFixed(2));
        sk.warmLevel = sk.level;
        if (sk.level > prevLevel) anyLevelRaised = true;
      } else {
        sk.warmLevel = Number(proposedWarm.toFixed(2));
      }
      anyWarmRaised = true;
    } else {
      sk.level = Number(clamp(prevLevel + baseStep, 1, 100).toFixed(2));
      sk.warmLevel = sk.level;
      if (sk.level > prevLevel) anyLevelRaised = true;
    }

    skillDeltas[skill] = {
      levelDelta: Number((sk.level - prevLevel).toFixed(2)),
      warmDelta: Number((sk.warmLevel - prevWarm).toFixed(2)),
      sessionGain: Math.floor(sk.level) - Math.floor(sk.sessionInitial),
      newLevel: sk.level,
      newWarm: sk.warmLevel,
      unlockedNow: false,
    };
  }

  // Progressive skill unlocking (+ -> - -> * -> ÷ -> advanced) when prior track reaches Lv 4
  const newlyUnlockedSkills: SkillId[] = [];
  for (let i = 0; i < ALL_SKILLS.length - 1; i++) {
    const cur = ALL_SKILLS[i];
    const nxt = ALL_SKILLS[i + 1];
    if (nextSkills[cur].level >= UNLOCK_THRESHOLD_LEVEL && !nextSkills[nxt].unlocked) {
      nextSkills[nxt].unlocked = true;
      nextSkills[nxt].enabled = true;
      skillDeltas[nxt].unlockedNow = true;
      newlyUnlockedSkills.push(nxt);
    }
  }

  let status: RoundOutcomeSummary['status'] = 'hold';
  let nextComboLen = profile.combos.next;
  let nextStreak = profile.combos.streak;

  if (abortedAttempt) {
    status = abortedAttempt.outcome === 'timeout' ? 'timeout' : 'aborted';
    // MathTrainer.ai client handler: on abort/timeout, combos.next resets to 3
    nextComboLen = 3;
    nextStreak = 0;
  } else if (roundPercentile < masteryThreshold) {
    status = 'hold';
  } else {
    status = anyLevelRaised ? 'advanced' : anyWarmRaised ? 'warming' : 'advanced';
    nextStreak += 1;
    // Grow combo dynamically by speed performance (Basic 3-9 -> Super 10-11 -> Hyper 12-13 -> Ultra 14+)
    const jump = roundPercentile >= 0.8 ? 3 : roundPercentile >= 0.65 ? 2 : 1;
    nextComboLen = clamp(profile.combos.next + jump, 3, 15);
  }

  const comboTierAchieved: ComboTier | null = solvedCount >= 3 ? getComboTier(solvedCount) : null;
  const comboTierAfter = getComboTier(nextComboLen);
  const tierRank: Record<ComboTier, number> = { Basic: 0, Super: 1, Hyper: 2, Ultra: 3 };
  const bestTier =
    comboTierAchieved && tierRank[comboTierAchieved] > tierRank[profile.combos.bestTier]
      ? comboTierAchieved
      : profile.combos.bestTier;

  const roundNumber = profile.totalRounds + 1;
  const totalWorkload = Number((profile.mentalWorkload + workloadGained).toFixed(1));
  const activityLog =
    solvedCount > 0
      ? [
          ...profile.activityLog,
          { epoch: nowEpoch, questions: solvedCount, workload: Number(workloadGained.toFixed(2)) },
        ].slice(-500)
      : profile.activityLog;

  const tempProfile: AdaptiveProfileState = {
    ...profile,
    skills: nextSkills,
    combos: {
      next: nextComboLen,
      streak: nextStreak,
      bestTier,
      bestLength: Math.max(profile.combos.bestLength, solvedCount),
      longestToday: Math.max(profile.combos.longestToday, solvedCount),
    },
    tagStats,
    recentKeys: [...profile.recentKeys, ...newKeys].slice(-50),
    activityLog,
    mentalWorkload: totalWorkload,
    totalRounds: roundNumber,
    totalSolved: profile.totalSolved + solvedCount,
    lastActiveAt: nowIso,
  };

  const overallLevel = Number(computeOverallSkillLevel(tempProfile).toFixed(2));
  const historyPoint = {
    round: roundNumber,
    timestamp: nowIso,
    sessionId: profile.sessionId,
    overallLevel,
    add: nextSkills.add.level,
    sub: nextSkills.sub.level,
    mul: nextSkills.mul.level,
    div: nextSkills.div.level,
    advanced: nextSkills.advanced.level,
    mentalWorkload: totalWorkload,
    roundPercentile: Math.round(roundPercentile * 100),
  };

  const nextProfile: AdaptiveProfileState = {
    ...tempProfile,
    history: [...profile.history, historyPoint].slice(-80),
    updatedAt: Date.now(),
  };

  return {
    nextProfile,
    summary: {
      roundNumber,
      status,
      solvedCount,
      comboTierAchieved,
      comboTierAfter,
      nextComboLength: nextComboLen,
      speedAdjective,
      attempts,
      roundPercentile,
      masteryThreshold,
      workloadGained: Number(workloadGained.toFixed(1)),
      skillDeltas,
      abortedAttempt,
      newlyUnlockedSkills,
    },
  };
}

export function getTopWeaknessTags(
  profile: AdaptiveProfileState,
  limit = 6
): Array<{ tag: CognitiveTag; stat: TagStat; severity: number }> {
  const entries = Object.entries(profile.tagStats) as Array<[CognitiveTag, TagStat | undefined]>;
  return entries
    .filter((pair): pair is [CognitiveTag, TagStat] => Boolean(pair[1] && pair[1].attempts >= 1))
    .map(([tag, stat]) => ({
      tag,
      stat,
      severity: stat.ratioEma + stat.abortEma * 1.5,
    }))
    .sort((a, b) => b.severity - a.severity)
    .slice(0, limit);
}

export function evaluateAttempt(
  problem: AdaptiveProblem,
  timeSec: number,
  outcome: 'solved' | 'aborted' | 'timeout'
): QuestionAttemptResult {
  const safeTime = Number(Math.max(0.05, timeSec).toFixed(2));
  const ratio = Number((safeTime / Math.max(0.25, problem.alpha)).toFixed(2));
  const percentile =
    outcome === 'solved' ? computeSpeedPercentile(safeTime, problem.alpha) : 0;

  return {
    problem,
    timeSec: safeTime,
    ratio,
    percentile,
    outcome,
    epoch: Math.round(Date.now() / 1000),
  };
}

export function calibrateProfileLevel(
  profile: AdaptiveProfileState,
  targetLevel: number,
  preset?: SpeedTargetPreset
): AdaptiveProfileState {
  const lvl = clamp(targetLevel, 1, 95);
  const nextSkills = { ...profile.skills };
  for (const s of ALL_SKILLS) {
    nextSkills[s] = {
      ...nextSkills[s],
      level: lvl,
      warmLevel: lvl,
      sessionInitial: lvl,
      unlocked: true,
      enabled: true,
      recentPerf: [],
    };
  }
  const updated: AdaptiveProfileState = {
    ...profile,
    skills: nextSkills,
    speedPreset: preset ?? profile.speedPreset,
    updatedAt: Date.now(),
  };
  return updated;
}
