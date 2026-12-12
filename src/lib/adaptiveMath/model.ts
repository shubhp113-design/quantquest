import type { AdaptiveProblem, CognitiveTag, SkillId } from './types';

/**
 * Frozen cognitive-load reference model.
 * Weights are intentionally immutable so user speed gains strictly advance level
 * without shifting the underlying difficulty scale.
 */
export const LOG_LOGISTIC_BETA = 3.0;

export const LEVEL_BOUNDS: Record<SkillId, { lnMin: number; lnMax: number }> = {
  add: { lnMin: 0.35, lnMax: 3.25 },
  sub: { lnMin: 0.45, lnMax: 3.55 },
  mul: { lnMin: 0.1, lnMax: 4.05 },
  div: { lnMin: 0.2, lnMax: 4.05 },
};

const HARD_MUL_DIGITS = new Set([3, 4, 6, 7, 8, 9]);
const VERY_HARD_MUL_DIGITS = new Set([7, 8, 9]);
const EASY_MUL_DIGITS = new Set([0, 1, 2, 5]);
const EASY_DIVISORS = new Set([2, 4, 5, 10]);
const HARD_1DIGIT_DIVISORS = new Set([7, 8, 9]);
const EASY_2DIGIT_DIVISORS = new Set([11, 12, 15, 20, 25, 30, 40, 50]);

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function digitCount(n: number): number {
  return Math.max(1, Math.abs(Math.trunc(n)).toString().length);
}

function countTrailingZeros(n: number): number {
  if (n === 0) return 1;
  let x = Math.abs(Math.trunc(n));
  let count = 0;
  while (x > 0 && x % 10 === 0) {
    count++;
    x = Math.floor(x / 10);
  }
  return count;
}

function isNearRound(n: number): boolean {
  if (n <= 10) return false;
  const mod10 = n % 10;
  if (mod10 === 1 || mod10 === 2 || mod10 === 8 || mod10 === 9) return true;
  if (n >= 90) {
    const mod100 = n % 100;
    if (mod100 <= 2 || mod100 >= 98) return true;
  }
  return false;
}

function analyzeAdditionCarries(a: number, b: number): { carries: number; chainedCarries: number } {
  let x = a;
  let y = b;
  let carry = 0;
  let carries = 0;
  let chainedCarries = 0;
  while (x > 0 || y > 0) {
    const dx = x % 10;
    const dy = y % 10;
    const sum = dx + dy + carry;
    if (sum >= 10) {
      carries++;
      if (carry === 1 && dx + dy === 9) {
        chainedCarries++;
      }
      carry = 1;
    } else {
      carry = 0;
    }
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return { carries, chainedCarries };
}

function analyzeSubtractionBorrows(
  minuend: number,
  subtrahend: number
): { borrows: number; chainedZeroBorrows: number } {
  let x = minuend;
  let y = subtrahend;
  let borrow = 0;
  let borrows = 0;
  let chainedZeroBorrows = 0;

  while (x > 0 || y > 0) {
    const dx = x % 10;
    const dy = y % 10;
    if (borrow === 1 && dx === 0) {
      chainedZeroBorrows++;
    }
    if (dx - borrow < dy) {
      borrows++;
      borrow = 1;
    } else {
      borrow = 0;
    }
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return { borrows, chainedZeroBorrows };
}

function analyzeMulPartialCarries(a: number, b: number): number {
  const digitsA = String(a).split('').map(Number).reverse();
  const digitsB = String(b).split('').map(Number).reverse();
  let carries = 0;
  const colSums = new Array<number>(digitsA.length + digitsB.length).fill(0);

  for (let i = 0; i < digitsA.length; i++) {
    let mulCarry = 0;
    for (let j = 0; j < digitsB.length; j++) {
      const prod = digitsA[i] * digitsB[j] + mulCarry;
      if (prod >= 10) {
        carries++;
        mulCarry = Math.floor(prod / 10);
      } else {
        mulCarry = 0;
      }
      colSums[i + j] += prod % 10;
    }
    if (mulCarry > 0) {
      colSums[i + digitsB.length] += mulCarry;
    }
  }

  let addCarry = 0;
  for (let k = 0; k < colSums.length; k++) {
    const total = colSums[k] + addCarry;
    if (total >= 10) {
      carries++;
      addCarry = Math.floor(total / 10);
    } else {
      addCarry = 0;
    }
  }
  return carries;
}

function analyzeDivisionBorrows(dividend: number, divisor: number): number {
  const str = String(dividend);
  let remainder = 0;
  let totalBorrows = 0;
  for (let i = 0; i < str.length; i++) {
    const cur = remainder * 10 + Number(str[i]);
    const qDigit = Math.floor(cur / divisor);
    if (qDigit > 0) {
      const sub = qDigit * divisor;
      totalBorrows += analyzeSubtractionBorrows(cur, sub).borrows;
      remainder = cur - sub;
    } else {
      remainder = cur;
    }
  }
  return totalBorrows;
}

/**
 * Log-logistic speed percentile:
 * percentile(t) = 1 - 1 / (1 + (t / alpha)^(-beta))
 * Higher percentile = faster than reference cohort. At t === alpha, percentile === 0.50.
 */
export function computeSpeedPercentile(timeSec: number, alphaSec: number): number {
  const safeT = Math.max(0.05, timeSec);
  const safeA = Math.max(0.25, alphaSec);
  const ratio = safeT / safeA;
  return 1 - 1 / (1 + Math.pow(ratio, -LOG_LOGISTIC_BETA));
}

export function mapLnAlphaToLevel(skill: SkillId, lnAlpha: number): number {
  const { lnMin, lnMax } = LEVEL_BOUNDS[skill];
  const norm = (lnAlpha - lnMin) / (lnMax - lnMin);
  return clamp(1 + norm * 99, 1, 100);
}

export function mapLevelToTargetLnAlpha(skill: SkillId, level: number): number {
  const { lnMin, lnMax } = LEVEL_BOUNDS[skill];
  const norm = clamp((level - 1) / 99, 0, 1);
  return lnMin + norm * (lnMax - lnMin);
}

export function computeTimeoutSeconds(alphaSec: number): number {
  return Number(clamp(alphaSec * 4.0, 8.0, 90.0).toFixed(1));
}

function roundToNearest10(n: number): number {
  return Math.round(n / 10) * 10;
}

function splitPlaceValues(n: number): number[] {
  const digits = String(n).split('').map(Number);
  const parts: number[] = [];
  for (let i = 0; i < digits.length; i++) {
    const val = digits[i] * Math.pow(10, digits.length - 1 - i);
    if (val > 0) parts.push(val);
  }
  return parts;
}

export function generateMentalSteps(skill: SkillId, a: number, b: number, answer: number): string[] {
  if (skill === 'add') {
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    if (small <= 9 && big <= 9) {
      return [`Direct fact: ${a} + ${b} = ${answer}`];
    }
    const rounded = roundToNearest10(small);
    const diff = rounded - small;
    if (small > 10 && Math.abs(diff) <= 2 && diff !== 0) {
      const mid = big + rounded;
      const sign = diff > 0 ? '−' : '+';
      return [
        `Round ${small} to ${rounded} (${diff > 0 ? `+${diff}` : `${diff}`})`,
        `Add the round number: ${big} + ${rounded} = ${mid}`,
        `Compensate: ${mid} ${sign} ${Math.abs(diff)} = ${answer}`,
      ];
    }
    const parts = splitPlaceValues(small);
    const steps: string[] = [`Start with ${big} and add ${small} left-to-right:`];
    let running = big;
    for (const p of parts) {
      const next = running + p;
      steps.push(`${running} + ${p} = ${next}`);
      running = next;
    }
    return steps;
  }

  if (skill === 'sub') {
    if (a <= 20 && b <= 9) {
      return [`Direct fact: ${a} − ${b} = ${answer}`];
    }
    const rounded = roundToNearest10(b);
    const diff = rounded - b;
    if (b > 10 && Math.abs(diff) <= 2 && diff !== 0) {
      const mid = a - rounded;
      const sign = diff > 0 ? '+' : '−';
      return [
        `Round subtrahend ${b} to ${rounded} (${diff > 0 ? `+${diff}` : `${diff}`})`,
        `Subtract round value: ${a} − ${rounded} = ${mid}`,
        `Compensate: ${mid} ${sign} ${Math.abs(diff)} = ${answer}`,
      ];
    }
    const parts = splitPlaceValues(b);
    const steps: string[] = [`Subtract ${b} from ${a} left-to-right:`];
    let running = a;
    for (const p of parts) {
      const next = running - p;
      steps.push(`${running} − ${p} = ${next}`);
      running = next;
    }
    return steps;
  }

  if (skill === 'mul') {
    if (a <= 12 && b <= 12) {
      return [`Core multiplication fact: ${a} × ${b} = ${answer}`];
    }
    if (a === 11 || b === 11) {
      const other = a === 11 ? b : a;
      return [
        `×11 shortcut: multiply by 10, then add once more`,
        `${other} × 10 = ${other * 10}`,
        `${other * 10} + ${other} = ${answer}`,
      ];
    }
    if (a === 25 || b === 25) {
      const other = a === 25 ? b : a;
      const q = Math.floor(other / 4);
      const r = other % 4;
      return [
        `×25 shortcut: multiply by 100 and divide by 4`,
        `${other} ÷ 4 = ${q}${r > 0 ? ` remainder ${r}` : ''}`,
        `${q} × 100${r > 0 ? ` + ${r} × 25` : ''} = ${answer}`,
      ];
    }
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    const roundedSmall = roundToNearest10(small);
    const diffSmall = roundedSmall - small;
    if (small > 12 && Math.abs(diffSmall) === 1) {
      const base = big * roundedSmall;
      const sign = diffSmall > 0 ? '−' : '+';
      return [
        `Near-round shortcut: rewrite ${small} as ${roundedSmall} ${sign} 1`,
        `${big} × ${roundedSmall} = ${base}`,
        `${base} ${sign} ${big} = ${answer}`,
      ];
    }
    const parts = splitPlaceValues(small);
    if (parts.length === 1) {
      const bigParts = splitPlaceValues(big);
      const partials = bigParts.map((p) => `${p} × ${small} = ${p * small}`);
      return [
        `Split ${big} left-to-right and multiply by ${small}:`,
        ...partials,
        `Sum partial products: ${bigParts.map((p) => p * small).join(' + ')} = ${answer}`,
      ];
    }
    const steps: string[] = [`Distribute ${big} across ${small} (${parts.join(' + ')}):`];
    const partials: number[] = [];
    for (const p of parts) {
      const prod = big * p;
      partials.push(prod);
      steps.push(`${big} × ${p} = ${prod}`);
    }
    steps.push(`Sum partials: ${partials.join(' + ')} = ${answer}`);
    return steps;
  }

  // Division: a / b = answer
  if (answer <= 12 && b <= 12) {
    return [`Inverse times-table fact: ${b} × ${answer} = ${a}, so ${a} ÷ ${b} = ${answer}`];
  }
  const steps: string[] = [`Chunk ${a} into multiples of ${b} left-to-right:`];
  const qParts = splitPlaceValues(answer);
  let remaining = a;
  for (const qp of qParts) {
    const chunk = qp * b;
    const nextRem = remaining - chunk;
    steps.push(`${b} × ${qp} = ${chunk}  →  remainder ${remaining} − ${chunk} = ${nextRem}`);
    remaining = nextRem;
  }
  steps.push(`Combine partial quotients: ${qParts.join(' + ')} = ${answer}`);
  return steps;
}

export function evaluateProblem(skill: SkillId, a: number, b: number): AdaptiveProblem {
  let answer = 0;
  let eq = '';
  let lnAlpha = 0;
  const tags = new Set<CognitiveTag>();

  if (skill === 'add') {
    answer = a + b;
    eq = `${a} + ${b}`;
    const d1 = digitCount(a);
    const d2 = digitCount(b);
    const dMax = Math.max(d1, d2);
    const dMin = Math.min(d1, d2);
    const { carries, chainedCarries } = analyzeAdditionCarries(a, b);
    const nearRound = isNearRound(a) || isNearRound(b) ? 1 : 0;
    const tz = Math.min(2, countTrailingZeros(a) + countTrailingZeros(b));

    lnAlpha =
      -0.35 +
      dMax * 0.42 +
      dMin * 0.3 +
      carries * 0.24 +
      chainedCarries * 0.14 -
      nearRound * 0.28 -
      tz * 0.22;

    if (dMax === 1) tags.add('single_digit');
    if (dMax >= 3) tags.add('multi_digit_3plus');
    if (carries === 1) tags.add('carry_1');
    else if (carries === 2) tags.add('carry_2');
    else if (carries >= 3) tags.add('carry_3plus');
    if (nearRound) tags.add('near_round');
    if (tz > 0) tags.add('trailing_zero');
  } else if (skill === 'sub') {
    answer = a - b;
    eq = `${a} − ${b}`;
    const d1 = digitCount(a);
    const d2 = digitCount(b);
    const dMax = Math.max(d1, d2);
    const dMin = Math.min(d1, d2);
    const { borrows, chainedZeroBorrows } = analyzeSubtractionBorrows(a, b);
    const nearRound = isNearRound(b) ? 1 : 0;
    const tz = Math.min(2, countTrailingZeros(a) + countTrailingZeros(b));

    lnAlpha =
      -0.25 +
      dMax * 0.42 +
      dMin * 0.3 +
      borrows * 0.27 +
      chainedZeroBorrows * 0.22 -
      nearRound * 0.26 -
      tz * 0.2;

    if (dMax === 1) tags.add('single_digit');
    if (dMax >= 3) tags.add('multi_digit_3plus');
    if (borrows === 1) tags.add('borrow_1');
    else if (borrows >= 2) tags.add('borrow_2');
    if (chainedZeroBorrows > 0) tags.add('borrow_zero');
    if (nearRound) tags.add('near_round');
    if (tz > 0) tags.add('trailing_zero');
  } else if (skill === 'mul') {
    answer = a * b;
    eq = `${a} × ${b}`;
    const d1 = digitCount(a);
    const d2 = digitCount(b);
    const dMax = Math.max(d1, d2);
    const dMin = Math.min(d1, d2);
    const allDigits = `${a}${b}`.split('').map(Number);

    let hardDigits = 0;
    let veryHardDigits = 0;
    let easyDigits = 0;
    for (const d of allDigits) {
      if (HARD_MUL_DIGITS.has(d)) hardDigits++;
      if (VERY_HARD_MUL_DIGITS.has(d)) veryHardDigits++;
      if (EASY_MUL_DIGITS.has(d)) easyDigits++;
      if (d === 6) tags.add('mul_digit_6');
      if (d === 7) tags.add('mul_digit_7');
      if (d === 8) tags.add('mul_digit_8');
      if (d === 9) tags.add('mul_digit_9');
    }

    const partialCarries = analyzeMulPartialCarries(a, b);
    const isTimesTable = a <= 12 && b <= 12 ? 1 : 0;
    const isX11 = (a === 11 || b === 11) && Math.max(a, b) > 12 ? 1 : 0;
    const isX25 = (a === 25 || b === 25) && Math.max(a, b) > 4 ? 1 : 0;
    const nearRound =
      ((a > 12 && (a % 10 === 1 || a % 10 === 9)) ||
        (b > 12 && (b % 10 === 1 || b % 10 === 9))) &&
      !isX11
        ? 1
        : 0;

    lnAlpha =
      -0.55 +
      (d1 + d2) * 0.38 +
      d1 * d2 * 0.16 +
      hardDigits * 0.14 +
      veryHardDigits * 0.08 -
      easyDigits * 0.1 +
      partialCarries * 0.15 -
      isTimesTable * 0.45 -
      isX11 * 0.4 -
      isX25 * 0.35 -
      nearRound * 0.22;

    if (isTimesTable) tags.add('times_table');
    if (easyDigits >= 2 && hardDigits <= 1) tags.add('mul_easy_digit');
    if (partialCarries >= 3) tags.add('mul_partial_carry');
    if (isX11) tags.add('mul_x11');
    if (isX25) tags.add('mul_x25');
    if (nearRound) tags.add('near_round');
    if (dMax === 2 && dMin === 2) tags.add('mul_2x2');
    if (dMax >= 3 && dMin >= 2) tags.add('mul_3x2');
  } else {
    // Division: a is dividend, b is divisor
    answer = Math.trunc(a / b);
    eq = `${a} ÷ ${b}`;
    const qDigits = digitCount(answer);
    const dDigits = digitCount(b);
    let divisorTier = 1.0;

    if (EASY_DIVISORS.has(b)) {
      divisorTier = 0.0;
      tags.add('div_easy_divisor');
    } else if (dDigits === 1) {
      if (HARD_1DIGIT_DIVISORS.has(b)) {
        divisorTier = 2.0;
        tags.add('div_hard_1digit');
      } else {
        divisorTier = 1.0;
      }
    } else {
      tags.add('div_2digit');
      divisorTier = EASY_2DIGIT_DIVISORS.has(b) ? 2.6 : 3.8;
    }

    const longDivBorrows = analyzeDivisionBorrows(a, b);
    const tzDiscount = a % 10 === 0 && b % 10 === 0 ? 1 : 0;

    lnAlpha = -0.3 + qDigits * 0.52 + divisorTier * 0.42 + longDivBorrows * 0.18 - tzDiscount * 0.3;

    if (qDigits === 2) tags.add('div_quot_2digit');
    if (qDigits >= 3) tags.add('div_quot_3plus');
    if (longDivBorrows >= 3) tags.add('div_borrow_heavy');
    if (tzDiscount > 0) tags.add('trailing_zero');
  }

  const clampedLn = Math.max(0.05, lnAlpha);
  const alpha = Number(Math.exp(clampedLn).toFixed(2));
  const estimatedLevel = Number(mapLnAlphaToLevel(skill, clampedLn).toFixed(1));
  const timeoutSec = computeTimeoutSeconds(alpha);
  const steps = generateMentalSteps(skill, a, b, answer);
  const key = `${skill}:${a}:${b}`;

  return {
    id: `${key}:${Math.random().toString(36).slice(2, 7)}`,
    key,
    skill,
    a,
    b,
    answer,
    eq,
    alpha,
    lnAlpha: clampedLn,
    estimatedLevel,
    timeoutSec,
    tags: Array.from(tags),
    steps,
  };
}
