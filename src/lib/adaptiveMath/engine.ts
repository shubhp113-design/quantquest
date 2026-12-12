import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { computeSpeedPercentile, evaluateProblem } from './model';
import {
  SPEED_PRESETS,
  type AdaptiveProblem,
  type AdaptiveProfileState,
  type CognitiveTag,
  type ComboTier,
  type QuestionAttemptResult,
  type RoundOutcomeSummary,
  type SkillId,
  type SpeedTargetPreset,
  type TagStat,
} from './types';

export const ADAPTIVE_STORAGE_KEY = 'qq_adaptive_math_v1';

const DECAY_RATE = 0.65;
const AGGRESSION = 0.95;
const TAG_EMA_ALPHA = 0.25;
const SESSION_COOLDOWN_MS = 20 * 60 * 1000; // 20 min gap triggers a fresh warm-up dip
const ALL_SKILLS: SkillId[] = ['add', 'sub', 'mul', 'div'];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function randInt(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

export function getComboTier(length: number): ComboTier {
  if (length >= 10) return 'Ultra';
  if (length >= 7) return 'Hyper';
  if (length >= 5) return 'Super';
  return 'Basic';
}

export function computeWarmStart(level: number): number {
  if (level <= 2.5) return 1.0;
  const dip = clamp(level * 0.08, 1.5, 6.0);
  return Number(clamp(level - dip, 1.0, level).toFixed(2));
}

export function createDefaultProfile(startingLevel = 1.0): AdaptiveProfileState {
  const lvl = clamp(startingLevel, 1.0, 95.0);
  const warm = lvl > 2 ? computeWarmStart(lvl) : lvl;
  const makeSkill = () => ({
    level: lvl,
    warmLevel: warm,
    enabled: true,
    solvedCount: 0,
    recentPerf: [],
    lastPlayedAt: null,
  });

  return {
    version: 1,
    skills: {
      add: makeSkill(),
      sub: makeSkill(),
      mul: makeSkill(),
      div: makeSkill(),
    },
    combos: {
      next: 3,
      streak: 0,
      bestTier: 'Basic',
      bestLength: 3,
    },
    tagStats: {},
    recentKeys: [],
    mentalWorkload: 0,
    totalRounds: 0,
    totalSolved: 0,
    speedPreset: 'standard',
    history: [],
    lastActiveAt: null,
  };
}

export function loadAdaptiveProfile(): AdaptiveProfileState {
  const saved = readLocalJSON<AdaptiveProfileState | null>(ADAPTIVE_STORAGE_KEY, null);
  if (!saved || !saved.skills) {
    return createDefaultProfile(1.0);
  }

  const now = Date.now();
  const lastActive = saved.lastActiveAt ? new Date(saved.lastActiveAt).getTime() : 0;
  const needsWarmup = lastActive > 0 && now - lastActive > SESSION_COOLDOWN_MS;

  const base = createDefaultProfile(1.0);
  const skills: AdaptiveProfileState['skills'] = { ...base.skills };

  for (const s of ALL_SKILLS) {
    const src = saved.skills[s];
    if (src) {
      const level = clamp(Number(src.level) || 1.0, 1.0, 100.0);
      const warmLevel = needsWarmup
        ? computeWarmStart(level)
        : clamp(Number(src.warmLevel) || level, 1.0, level);
      skills[s] = {
        level,
        warmLevel,
        enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
        solvedCount: Number(src.solvedCount) || 0,
        recentPerf: Array.isArray(src.recentPerf) ? src.recentPerf.slice(0, 12) : [],
        lastPlayedAt: src.lastPlayedAt ?? null,
      };
    }
  }

  return {
    version: 1,
    skills,
    combos: {
      next: clamp(Number(saved.combos?.next) || 3, 3, 12),
      streak: Number(saved.combos?.streak) || 0,
      bestTier: saved.combos?.bestTier ?? 'Basic',
      bestLength: Number(saved.combos?.bestLength) || 3,
    },
    tagStats: saved.tagStats ?? {},
    recentKeys: Array.isArray(saved.recentKeys) ? saved.recentKeys.slice(-40) : [],
    mentalWorkload: Number(saved.mentalWorkload) || 0,
    totalRounds: Number(saved.totalRounds) || 0,
    totalSolved: Number(saved.totalSolved) || 0,
    speedPreset: saved.speedPreset ?? 'standard',
    history: Array.isArray(saved.history) ? saved.history.slice(-60) : [],
    lastActiveAt: saved.lastActiveAt ?? null,
  };
}

export function saveAdaptiveProfile(profile: AdaptiveProfileState): void {
  writeLocalJSON(ADAPTIVE_STORAGE_KEY, profile);
}

export function getEnabledSkills(profile: AdaptiveProfileState): SkillId[] {
  const active = ALL_SKILLS.filter((s) => profile.skills[s].enabled);
  return active.length > 0 ? active : ['add'];
}

export function computeOverallSkillLevel(profile: AdaptiveProfileState): number {
  const enabled = getEnabledSkills(profile);
  const sum = enabled.reduce((acc, s) => acc + profile.skills[s].level, 0);
  return sum / enabled.length;
}

export function computeOverallWarmRatio(profile: AdaptiveProfileState): number {
  const enabled = getEnabledSkills(profile);
  const ratios = enabled.map((s) => {
    const sk = profile.skills[s];
    return sk.level > 0 ? clamp(sk.warmLevel / sk.level, 0, 1) : 1;
  });
  return ratios.reduce((a, b) => a + b, 0) / ratios.length;
}

/**
 * Generates diverse candidate operands spanning the difficulty band around targetLevel.
 * Covers Levels 1-100 smoothly up to 4-digit +/- , 3x2 *, and 6x2 /.
 */
function sampleCandidateOperands(skill: SkillId, targetLevel: number): [number, number] {
  const jittered = clamp(targetLevel + (Math.random() - 0.5) * 14, 1, 100);

  if (skill === 'add') {
    if (jittered < 14) return [randInt(2, 9), randInt(2, 9)];
    if (jittered < 28) return [randInt(11, 89), randInt(3, 9)];
    if (jittered < 46) return [randInt(12, 98), randInt(12, 98)];
    if (jittered < 64) return [randInt(110, 899), randInt(15, 99)];
    if (jittered < 82) return [randInt(115, 989), randInt(115, 989)];
    if (jittered < 92) return [randInt(1100, 8999), randInt(150, 999)];
    return [randInt(1200, 9899), randInt(1200, 9899)];
  }

  if (skill === 'sub') {
    let a = 10;
    let b = 4;
    if (jittered < 14) {
      b = randInt(2, 9);
      a = b + randInt(1, 9);
    } else if (jittered < 28) {
      b = randInt(3, 9);
      a = randInt(15, 95);
    } else if (jittered < 46) {
      b = randInt(12, 85);
      a = randInt(b + 5, 99);
    } else if (jittered < 64) {
      b = randInt(18, 99);
      a = randInt(120, 950);
    } else if (jittered < 80) {
      b = randInt(115, 790);
      a = randInt(b + 45, 999);
      // Occasionally generate chained zero borrow patterns like 5003 - 1789
      if (Math.random() < 0.25) {
        a = randInt(2, 9) * 100 + randInt(0, 7);
        b = randInt(115, a - 15);
      }
    } else if (jittered < 92) {
      b = randInt(250, 999);
      a = randInt(1100, 8999);
      if (Math.random() < 0.3) {
        a = randInt(2, 9) * 1000 + randInt(1, 9);
        b = randInt(250, 999);
      }
    } else {
      b = randInt(1150, 6999);
      a = randInt(b + 250, 9999);
      if (Math.random() < 0.35) {
        a = randInt(4, 9) * 1000 + randInt(1, 9);
        b = randInt(1150, a - 200);
      }
    }
    return [a, b];
  }

  if (skill === 'mul') {
    if (jittered < 14) return [randInt(2, 9), randInt(2, 6)];
    if (jittered < 26) return [randInt(3, 12), randInt(3, 12)];
    if (jittered < 40) return [randInt(11, 49), randInt(3, 9)];
    if (jittered < 54) return [randInt(21, 99), randInt(3, 9)];
    if (jittered < 66) return [randInt(105, 499), randInt(3, 9)];
    if (jittered < 80) return [randInt(12, 96), randInt(12, 69)];
    if (jittered < 90) return [randInt(24, 99), randInt(24, 99)];
    return [randInt(112, 899), randInt(13, 89)];
  }

  // Division: construct exact dividend = divisor * quotient
  let divisor = 2;
  let quotient = 4;
  if (jittered < 15) {
    divisor = [2, 3, 4, 5, 10][randInt(0, 4)];
    quotient = randInt(2, 9);
  } else if (jittered < 28) {
    divisor = randInt(3, 9);
    quotient = randInt(3, 12);
  } else if (jittered < 44) {
    divisor = randInt(3, 9);
    quotient = randInt(12, 89);
  } else if (jittered < 58) {
    divisor = randInt(4, 9);
    quotient = randInt(105, 499);
  } else if (jittered < 72) {
    divisor = randInt(11, 29);
    quotient = randInt(12, 79);
  } else if (jittered < 85) {
    divisor = randInt(13, 69);
    quotient = randInt(25, 299);
  } else {
    // Up to 6-digit dividend ÷ 2-digit divisor
    divisor = randInt(14, 89);
    quotient = randInt(350, 4999);
  }
  return [divisor * quotient, divisor];
}

function computeTagQuality(
  problem: AdaptiveProblem,
  tagStats: Partial<Record<CognitiveTag, TagStat>>,
  recentKeys: string[]
): number {
  let weaknessSignal = 0.25; // mild default exploration prior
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
  } else {
    // Soft penalty if same skill + identical answer appeared very recently
    const recentTail = recentKeys.slice(-8);
    if (recentTail.some((k) => k.startsWith(`${problem.skill}:${problem.a}:`))) {
      recencyPenalty = 0.25;
    }
  }

  return clamp(weaknessSignal - recencyPenalty, 0, 1);
}

/**
 * Ranks candidate problems via:
 * score(q) = 0.6 * target_match(q, warm_level) + 0.4 * quality(q)
 */
export function buildLookaheadQueue(
  profile: AdaptiveProfileState,
  count: number
): AdaptiveProblem[] {
  const enabled = getEnabledSkills(profile);
  const queue: AdaptiveProblem[] = [];
  const usedKeys = new Set<string>();

  // Weight skill sampling slightly toward skills currently warming up or behind average
  const avgLevel = computeOverallSkillLevel(profile);
  const skillWeights = enabled.map((s) => {
    const sk = profile.skills[s];
    const warmingBoost = sk.warmLevel < sk.level - 0.25 ? 1.35 : 1.0;
    const lagBoost = sk.level < avgLevel - 2 ? 1.2 : 1.0;
    return { skill: s, weight: warmingBoost * lagBoost };
  });
  const totalWeight = skillWeights.reduce((acc, item) => acc + item.weight, 0);

  const pickSkill = (slotIdx: number): SkillId => {
    // Guarantee coverage across enabled skills when round length >= enabled.length
    if (slotIdx < enabled.length) {
      return enabled[(slotIdx + profile.totalRounds) % enabled.length];
    }
    let r = Math.random() * totalWeight;
    for (const item of skillWeights) {
      r -= item.weight;
      if (r <= 0) return item.skill;
    }
    return enabled[0];
  };

  for (let i = 0; i < count; i++) {
    const skill = pickSkill(i);
    const warmLevel = profile.skills[skill].warmLevel;
    const sigma = 4.8;

    let bestProblem: AdaptiveProblem | null = null;
    let bestScore = -Infinity;

    for (let c = 0; c < 48; c++) {
      const [a, b] = sampleCandidateOperands(skill, warmLevel);
      const candidate = evaluateProblem(skill, a, b);
      if (usedKeys.has(candidate.key)) continue;

      const diff = candidate.estimatedLevel - warmLevel;
      const targetMatch = Math.exp(-(diff * diff) / (2 * sigma * sigma));
      const quality = computeTagQuality(candidate, profile.tagStats, profile.recentKeys);
      const totalScore = 0.6 * targetMatch + 0.4 * quality;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestProblem = candidate;
      }
    }

    if (!bestProblem) {
      const [a, b] = sampleCandidateOperands(skill, warmLevel);
      bestProblem = evaluateProblem(skill, a, b);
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
          ((1 - TAG_EMA_ALPHA) * prev.ratioEma + TAG_EMA_ALPHA * (isAbort ? Math.max(1.8, clampedRatio) : clampedRatio)).toFixed(3)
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
 * Applies the 3-outcome MathTrainer.ai progression update after a round ends.
 */
export function applyRoundOutcome(
  profile: AdaptiveProfileState,
  attempts: QuestionAttemptResult[]
): { nextProfile: AdaptiveProfileState; summary: RoundOutcomeSummary } {
  const nowIso = new Date().toISOString();
  const masteryThreshold = SPEED_PRESETS[profile.speedPreset].threshold;
  const comboTierBefore = getComboTier(profile.combos.next);

  // Update weakness tag stats & recent keys & mental workload for all solved questions
  let tagStats = { ...profile.tagStats };
  const newKeys: string[] = [];
  let workloadGained = 0;
  let solvedInRound = 0;

  for (const att of attempts) {
    tagStats = updateTagStats(tagStats, att);
    newKeys.push(att.problem.key);
    if (att.outcome === 'solved') {
      workloadGained += att.problem.alpha;
      solvedInRound += 1;
    }
  }

  const abortedAttempt = attempts.find((a) => a.outcome !== 'solved') ?? null;
  const solvedAttempts = attempts.filter((a) => a.outcome === 'solved');
  const roundPercentile =
    solvedAttempts.length > 0
      ? solvedAttempts.reduce((acc, a) => acc + a.percentile, 0) / solvedAttempts.length
      : 0;

  const nextSkills: AdaptiveProfileState['skills'] = {
    add: { ...profile.skills.add, recentPerf: [...profile.skills.add.recentPerf] },
    sub: { ...profile.skills.sub, recentPerf: [...profile.skills.sub.recentPerf] },
    mul: { ...profile.skills.mul, recentPerf: [...profile.skills.mul.recentPerf] },
    div: { ...profile.skills.div, recentPerf: [...profile.skills.div.recentPerf] },
  };

  const skillDeltas: RoundOutcomeSummary['skillDeltas'] = {
    add: { levelDelta: 0, warmDelta: 0, newLevel: nextSkills.add.level, newWarm: nextSkills.add.warmLevel },
    sub: { levelDelta: 0, warmDelta: 0, newLevel: nextSkills.sub.level, newWarm: nextSkills.sub.warmLevel },
    mul: { levelDelta: 0, warmDelta: 0, newLevel: nextSkills.mul.level, newWarm: nextSkills.mul.warmLevel },
    div: { levelDelta: 0, warmDelta: 0, newLevel: nextSkills.div.level, newWarm: nextSkills.div.warmLevel },
  };

  // Record solved count per skill regardless of round abort
  for (const att of solvedAttempts) {
    nextSkills[att.problem.skill].solvedCount += 1;
    nextSkills[att.problem.skill].lastPlayedAt = nowIso;
  }

  let status: RoundOutcomeSummary['status'] = 'hold';
  let nextComboLen = profile.combos.next;
  let nextStreak = profile.combos.streak;

  if (abortedAttempt) {
    // Outcome 1: Abort / Timeout -> reset next round length to 3, keep difficulty
    status = abortedAttempt.outcome === 'timeout' ? 'timeout' : 'aborted';
    nextComboLen = 3;
    nextStreak = 0;
  } else if (roundPercentile < masteryThreshold) {
    // Outcome 2: Solved, but speed below mastery threshold -> keep difficulty & combo length
    status = 'hold';
  } else {
    // Outcome 3: Solved cleanly above speed threshold -> advance warmLevel / level & grow combo
    const bySkill = new Map<SkillId, QuestionAttemptResult[]>();
    for (const att of solvedAttempts) {
      const list = bySkill.get(att.problem.skill) ?? [];
      list.push(att);
      bySkill.set(att.problem.skill, list);
    }

    let anyLevelRaised = false;
    let anyWarmRaised = false;

    for (const [skill, list] of bySkill.entries()) {
      const sk = nextSkills[skill];
      const skillAvgPct = list.reduce((acc, a) => acc + a.percentile, 0) / list.length;

      // Update exponentially decayed recent performance (newest first, decay_rate = 0.65)
      sk.recentPerf = [skillAvgPct, ...sk.recentPerf].slice(0, 10);
      let weightedSum = 0;
      let weightTotal = 0;
      for (let idx = 0; idx < sk.recentPerf.length; idx++) {
        const w = Math.pow(DECAY_RATE, idx);
        weightedSum += sk.recentPerf[idx] * w;
        weightTotal += w;
      }
      const decayedPerf = weightTotal > 0 ? weightedSum / weightTotal : skillAvgPct;

      // Step size scales with surplus above threshold, combo tier length, and AGGRESSION (0.95)
      const surplus = Math.max(0.05, decayedPerf - masteryThreshold + 0.12);
      const comboMultiplier = 1 + (profile.combos.next - 3) * 0.1;
      const baseStep = AGGRESSION * (0.55 + surplus * 2.4) * comboMultiplier;

      const prevLevel = sk.level;
      const prevWarm = sk.warmLevel;

      if (sk.warmLevel < sk.level - 0.01) {
        // Warming up toward established peak level: advance faster (1.75x)
        const warmStep = baseStep * 1.75;
        const proposedWarm = prevWarm + warmStep;
        if (proposedWarm >= prevLevel) {
          const overflow = (proposedWarm - prevLevel) * 0.55;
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
        newLevel: sk.level,
        newWarm: sk.warmLevel,
      };
    }

    status = anyLevelRaised ? 'advanced' : anyWarmRaised ? 'warming' : 'advanced';
    nextStreak += 1;
    nextComboLen = clamp(profile.combos.next + 1, 3, 12);
  }

  const comboTierAfter = getComboTier(nextComboLen);
  const tierRank: Record<ComboTier, number> = { Basic: 0, Super: 1, Hyper: 2, Ultra: 3 };
  const bestTier =
    tierRank[comboTierAfter] > tierRank[profile.combos.bestTier]
      ? comboTierAfter
      : profile.combos.bestTier;

  const roundNumber = profile.totalRounds + 1;
  const totalWorkload = Number((profile.mentalWorkload + workloadGained).toFixed(1));

  const tempProfile: AdaptiveProfileState = {
    ...profile,
    skills: nextSkills,
    combos: {
      next: nextComboLen,
      streak: nextStreak,
      bestTier,
      bestLength: Math.max(profile.combos.bestLength, nextComboLen),
    },
    tagStats,
    recentKeys: [...profile.recentKeys, ...newKeys].slice(-40),
    mentalWorkload: totalWorkload,
    totalRounds: roundNumber,
    totalSolved: profile.totalSolved + solvedInRound,
    lastActiveAt: nowIso,
  };

  const overallLevel = Number(computeOverallSkillLevel(tempProfile).toFixed(2));
  const historyPoint = {
    round: roundNumber,
    timestamp: nowIso,
    overallLevel,
    add: nextSkills.add.level,
    sub: nextSkills.sub.level,
    mul: nextSkills.mul.level,
    div: nextSkills.div.level,
    mentalWorkload: totalWorkload,
    roundPercentile: Math.round(roundPercentile * 100),
  };

  const nextProfile: AdaptiveProfileState = {
    ...tempProfile,
    history: [...profile.history, historyPoint].slice(-60),
  };

  saveAdaptiveProfile(nextProfile);

  return {
    nextProfile,
    summary: {
      roundNumber,
      status,
      comboTierBefore,
      comboTierAfter,
      nextComboLength: nextComboLen,
      attempts,
      roundPercentile,
      masteryThreshold,
      workloadGained: Number(workloadGained.toFixed(1)),
      skillDeltas,
      abortedAttempt,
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
      recentPerf: [],
    };
  }
  const updated: AdaptiveProfileState = {
    ...profile,
    skills: nextSkills,
    speedPreset: preset ?? profile.speedPreset,
  };
  saveAdaptiveProfile(updated);
  return updated;
}
