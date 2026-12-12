import type { AdaptiveProblem, CognitiveTag, MentalTip, SkillId } from './types';

/**
 * Frozen cognitive-load reference model calibrated against live MathTrainer.ai telemetry:
 * - Log-logistic shape beta = 3.55 (matches live 1+1/2+2/4+4 percentile curve)
 * - Minimum per-question timeout = 15s (matches MathTrainer.ai timeout floor)
 * - Scales smoothly from single-digit facts (Lv 1) up to:
 *   - 10-digit addition & subtraction (Lv 100)
 *   - 3×2-digit multiplication (Lv 100)
 *   - 6×2-digit division (Lv 100)
 *   - Advanced operations: squares, square roots, cubes, percentages, powers, compound ops (Lv 1–100)
 */
export const LOG_LOGISTIC_BETA = 3.55;

export const LEVEL_BOUNDS: Record<SkillId, { lnMin: number; lnMax: number }> = {
  add: { lnMin: 0.04, lnMax: 4.15 },
  sub: { lnMin: 0.06, lnMax: 4.3 },
  mul: { lnMin: 0.08, lnMax: 4.05 },
  div: { lnMin: 0.12, lnMax: 4.05 },
  advanced: { lnMin: 0.25, lnMax: 3.9 },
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
      if (carry === 1 && dx + dy === 9) chainedCarries++;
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
    if (borrow === 1 && dx === 0) chainedZeroBorrows++;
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
    if (mulCarry > 0) colSums[i + digitsB.length] += mulCarry;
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
 */
export function computeSpeedPercentile(timeSec: number, alphaSec: number): number {
  const safeT = Math.max(0.05, timeSec);
  const safeA = Math.max(0.25, alphaSec);
  const ratio = safeT / safeA;
  return 1 - 1 / (1 + Math.pow(ratio, -LOG_LOGISTIC_BETA));
}

export function getSpeedAdjective(percentile: number): string {
  if (percentile >= 0.9) return 'Blazing';
  if (percentile >= 0.78) return 'Outstanding';
  if (percentile >= 0.66) return 'Excellent';
  if (percentile >= 0.56) return 'Great';
  if (percentile >= 0.5) return 'Good';
  return 'Steady';
}

export function mapLnAlphaToLevel(skill: SkillId, lnAlpha: number): number {
  const { lnMin, lnMax } = LEVEL_BOUNDS[skill];
  const norm = (lnAlpha - lnMin) / (lnMax - lnMin);
  return clamp(1 + norm * 99, 1, 100);
}

/** Mirrors MathTrainer.ai minimum 15s timeout floor, scaling with ~4x alpha up to 90s */
export function computeTimeoutSeconds(alphaSec: number): number {
  return Number(clamp(Math.round(alphaSec * 4.0), 15, 90));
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

export function generateArithmeticTip(
  skill: Exclude<SkillId, 'advanced'>,
  a: number,
  b: number,
  answer: number
): MentalTip {
  if (skill === 'add') {
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    if (big <= 9 && small <= 9) {
      if (a === b) {
        return {
          headline: 'Doubles Fact',
          steps: [
            `Recognize the double: two groups of ${a}.`,
            `${a} + ${a} = ${answer}.`,
          ],
          takeaway: `Doubles like ${a} + ${a} = ${answer} are anchor points—use them to solve near-doubles like ${a} + ${a + 1} instantly.`,
        };
      }
      if (big + small > 10) {
        const toTen = 10 - big;
        const rem = small - toTen;
        return {
          headline: 'Bridge Through 10',
          steps: [
            `Start with the larger number (${big}) and see how much reaches 10: ${big} + ${toTen} = 10.`,
            `Split ${small} into ${toTen} + ${rem}.`,
            `Add the remainder to 10: 10 + ${rem} = ${answer}.`,
          ],
          takeaway: `Bridging through 10 turns every single-digit carry into an automatic lookup.`,
        };
      }
      return {
        headline: 'Core Addition Fact',
        steps: [
          `Start at ${big} and count/step up by ${small}.`,
          `${a} + ${b} = ${answer}.`,
        ],
        takeaway: `Locking in ${a} + ${b} = ${answer} speeds up every multi-digit column you will ever add.`,
      };
    }

    const rounded = roundToNearest10(small);
    const diff = rounded - small;
    if (small > 10 && small < 1000 && Math.abs(diff) <= 2 && diff !== 0) {
      const mid = big + rounded;
      const sign = diff > 0 ? '−' : '+';
      return {
        headline: 'Round & Compensate',
        steps: [
          `Round ${small.toLocaleString()} to the clean number ${rounded.toLocaleString()} (${diff > 0 ? `+${diff}` : `${diff}`}).`,
          `Add cleanly: ${big.toLocaleString()} + ${rounded.toLocaleString()} = ${mid.toLocaleString()}.`,
          `Compensate back: ${mid.toLocaleString()} ${sign} ${Math.abs(diff)} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Whenever an operand sits within ±2 of a multiple of 10, rounding eliminates carries completely.`,
      };
    }

    if (digitCount(big) >= 5) {
      // Chunk by thousands/groups for 5-10 digit additions
      return {
        headline: 'Left-to-Right Chunking (3-Digit Blocks)',
        steps: [
          `Align right-to-left or split into 3-digit comma groups: ${a.toLocaleString()} + ${b.toLocaleString()}.`,
          `Add high groups first while watching whether the next block overflows 1,000 (carry +1).`,
          `Combine groups to get ${answer.toLocaleString()}.`,
        ],
        takeaway: `Processing 2–3 digits per chunk reduces working-memory load on long additions.`,
      };
    }

    const parts = splitPlaceValues(small);
    const steps: string[] = [`Start with ${big.toLocaleString()} and add ${small.toLocaleString()} left-to-right:`];
    let running = big;
    for (const p of parts) {
      const next = running + p;
      steps.push(`${running.toLocaleString()} + ${p.toLocaleString()} = ${next.toLocaleString()}`);
      running = next;
    }
    return {
      headline: 'Left-to-Right Place-Value Addition',
      steps,
      takeaway: `Adding largest place values first lets you build the answer in the exact order you type it.`,
    };
  }

  if (skill === 'sub') {
    if (a <= 20 && b <= 9) {
      if (a > 10 && a - b < 10) {
        const downToTen = a - 10;
        const rem = b - downToTen;
        return {
          headline: 'Bridge Down Through 10',
          steps: [
            `Drop from ${a} down to 10 by subtracting ${downToTen}.`,
            `Subtract the remaining ${rem} from 10: 10 − ${rem} = ${answer}.`,
          ],
          takeaway: `Stepping down to 10 avoids mental borrowing on teen subtractions.`,
        };
      }
      return {
        headline: 'Direct Subtraction Fact',
        steps: [
          `Think of ${a} − ${b} as finding the gap from ${b} up to ${a}.`,
          `${b} + ${answer} = ${a}, so ${a} − ${b} = ${answer}.`,
        ],
        takeaway: `Pairing subtraction with its inverse addition fact makes small differences instant.`,
      };
    }

    const rounded = roundToNearest10(b);
    const diff = rounded - b;
    if (b > 10 && b < 1000 && Math.abs(diff) <= 2 && diff !== 0) {
      const mid = a - rounded;
      const sign = diff > 0 ? '+' : '−';
      return {
        headline: 'Round Subtrahend & Compensate',
        steps: [
          `Round ${b.toLocaleString()} to ${rounded.toLocaleString()} (${diff > 0 ? `+${diff}` : `${diff}`}).`,
          `Subtract the clean value: ${a.toLocaleString()} − ${rounded.toLocaleString()} = ${mid.toLocaleString()}.`,
          `Compensate: ${mid.toLocaleString()} ${sign} ${Math.abs(diff)} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Overshooting to a round subtrahend turns messy zero-borrows into a simple addition at the end.`,
      };
    }

    if (digitCount(a) >= 5) {
      return {
        headline: 'Complement / Block Subtraction',
        steps: [
          `Group ${a.toLocaleString()} − ${b.toLocaleString()} into 3-digit blocks.`,
          `For any block where the top is smaller than the bottom, borrow 1 from the block to the left and add the 1,000-complement.`,
          `Combine blocks to arrive at ${answer.toLocaleString()}.`,
        ],
        takeaway: `Checking if the next block needs a borrow lets you read off high-order digits left-to-right cleanly.`,
      };
    }

    const parts = splitPlaceValues(b);
    const steps: string[] = [`Subtract ${b.toLocaleString()} from ${a.toLocaleString()} left-to-right:`];
    let running = a;
    for (const p of parts) {
      const next = running - p;
      steps.push(`${running.toLocaleString()} − ${p.toLocaleString()} = ${next.toLocaleString()}`);
      running = next;
    }
    return {
      headline: 'Left-to-Right Subtraction',
      steps,
      takeaway: `Peeling off hundreds, tens, then ones keeps only one running number in working memory.`,
    };
  }

  if (skill === 'mul') {
    if (a <= 12 && b <= 12) {
      const big = Math.max(a, b);
      const small = Math.min(a, b);
      const steps =
        small >= 6
          ? [
              `Anchor off ×5 or ×10: ${big} × 5 = ${big * 5}.`,
              `Add ${small - 5} more group${small - 5 > 1 ? 's' : ''} of ${big}: ${big * 5} + ${big * (small - 5)} = ${answer}.`,
            ]
          : [`Direct times-table fact: ${a} × ${b} = ${answer}.`];
      return {
        headline: 'Times-Table Anchor',
        steps,
        takeaway: `Instant recall of 2×2 through 12×12 is the foundation for all 2×2 and 3×2 mental multiplication.`,
      };
    }

    if (a === 11 || b === 11) {
      const other = a === 11 ? b : a;
      return {
        headline: '×11 Shortcut',
        steps: [
          `Multiply by 10: ${other} × 10 = ${(other * 10).toLocaleString()}.`,
          `Add ${other} once more: ${(other * 10).toLocaleString()} + ${other} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Multiplying by 11 is always a shift-left plus one addition.`,
      };
    }

    if (a === 25 || b === 25) {
      const other = a === 25 ? b : a;
      const q = Math.floor(other / 4);
      const r = other % 4;
      return {
        headline: '×25 Quartering Shortcut',
        steps: [
          `Rewrite ×25 as (÷4) × 100.`,
          `${other} ÷ 4 = ${q}${r > 0 ? ` remainder ${r}` : ''}.`,
          `${q} × 100${r > 0 ? ` + ${r} × 25` : ''} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Dividing by 4 (halve twice) and appending two zeros is far faster than partial products.`,
      };
    }

    const big = Math.max(a, b);
    const small = Math.min(a, b);
    const roundedSmall = roundToNearest10(small);
    const diffSmall = roundedSmall - small;
    if (small > 12 && Math.abs(diffSmall) === 1) {
      const base = big * roundedSmall;
      const sign = diffSmall > 0 ? '−' : '+';
      return {
        headline: 'Near-Round Compensation',
        steps: [
          `Rewrite ${small} as ${roundedSmall} ${sign} 1.`,
          `Multiply cleanly: ${big} × ${roundedSmall} = ${base.toLocaleString()}.`,
          `Adjust: ${base.toLocaleString()} ${sign} ${big} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Factors ending in 9 or 1 collapse a 2-digit multiply into one easy product plus/minus one addition.`,
      };
    }

    const parts = splitPlaceValues(small);
    if (parts.length === 1) {
      const bigParts = splitPlaceValues(big);
      return {
        headline: 'Left-to-Right Distributive Split',
        steps: [
          `Break ${big} into ${bigParts.join(' + ')} and multiply each by ${small}:`,
          ...bigParts.map((p) => `${p} × ${small} = ${(p * small).toLocaleString()}`),
          `Accumulate totals: ${bigParts.map((p) => (p * small).toLocaleString()).join(' + ')} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Always accumulate partial products as you go so you never hold more than two numbers at once.`,
      };
    }

    const partials: number[] = [];
    const steps: string[] = [`Distribute ${big} across ${small} (${parts.join(' + ')}):`];
    for (const p of parts) {
      const prod = big * p;
      partials.push(prod);
      steps.push(`${big} × ${p} = ${prod.toLocaleString()}`);
    }
    steps.push(`Add partials: ${partials.map((x) => x.toLocaleString()).join(' + ')} = ${answer.toLocaleString()}.`);
    return {
      headline: 'Distributive Partial Products',
      steps,
      takeaway: `Split the smaller factor by place value, compute the tens product first, then fold in the ones.`,
    };
  }

  // Division: a / b = answer
  if (answer <= 12 && b <= 12) {
    return {
      headline: 'Inverse Times-Table Fact',
      steps: [
        `Ask: what multiplied by ${b} equals ${a}?`,
        `${b} × ${answer} = ${a}, therefore ${a} ÷ ${b} = ${answer}.`,
      ],
      takeaway: `Every basic division is just reverse multiplication—anchor on ${b} × 5 = ${b * 5} or ${b} × 10 = ${b * 10}.`,
    };
  }

  const qParts = splitPlaceValues(answer);
  const steps: string[] = [`Chunk ${a.toLocaleString()} into clean multiples of ${b}:`];
  let remaining = a;
  for (const qp of qParts) {
    const chunk = qp * b;
    const nextRem = remaining - chunk;
    steps.push(
      `${b} × ${qp.toLocaleString()} = ${chunk.toLocaleString()}  →  remainder ${remaining.toLocaleString()} − ${chunk.toLocaleString()} = ${nextRem.toLocaleString()}`
    );
    remaining = nextRem;
  }
  steps.push(`Sum partial quotients: ${qParts.map((x) => x.toLocaleString()).join(' + ')} = ${answer.toLocaleString()}.`);

  return {
    headline: 'Partial-Quotient Chunking',
    steps,
    takeaway: `Peeling off the largest round multiple of ${b} first exposes each digit of the quotient left-to-right.`,
  };
}

export function evaluateProblem(
  skill: Exclude<SkillId, 'advanced'>,
  a: number,
  b: number
): AdaptiveProblem {
  let answer = 0;
  let eq = '';
  let stacked: AdaptiveProblem['stacked'] = undefined;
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
    const tz = Math.min(3, countTrailingZeros(a) + countTrailingZeros(b));
    const isDouble = a === b && dMax === 1 ? 1 : 0;

    if (d1 > 4) {
      stacked = { top: a.toLocaleString(), op: '+', bottom: b.toLocaleString() };
    }

    // Calibrated so 1+1 -> ~1.06s (Lv ~2), 47+38 -> ~3.3s (Lv ~30), 10-digit -> ~60s (Lv 100)
    lnAlpha =
      -0.32 +
      dMax * 0.24 +
      dMin * 0.16 +
      carries * 0.19 +
      chainedCarries * 0.12 -
      nearRound * 0.22 -
      tz * 0.18 -
      isDouble * 0.08;

    if (dMax === 1) tags.add('single_digit');
    if (dMax >= 3 && dMax <= 4) tags.add('multi_digit_3plus');
    if (dMax >= 5) tags.add('mega_digit_5plus');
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
    const tz = Math.min(3, countTrailingZeros(a) + countTrailingZeros(b));
    const trivialDiff = answer <= 1 && dMax === 1 ? 1 : 0;

    if (d1 > 4) {
      stacked = { top: a.toLocaleString(), op: '−', bottom: b.toLocaleString() };
    }

    lnAlpha =
      -0.25 +
      dMax * 0.25 +
      dMin * 0.16 +
      borrows * 0.22 +
      chainedZeroBorrows * 0.2 -
      nearRound * 0.22 -
      tz * 0.16 -
      trivialDiff * 0.08;

    if (dMax === 1) tags.add('single_digit');
    if (dMax >= 3 && dMax <= 4) tags.add('multi_digit_3plus');
    if (dMax >= 5) tags.add('mega_digit_5plus');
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
  const tip = generateArithmeticTip(skill, a, b, answer);
  const key = `${skill}:${a}:${b}`;

  return {
    id: `${key}:${Math.random().toString(36).slice(2, 7)}`,
    key,
    skill,
    a,
    b,
    answer,
    eq,
    stacked,
    alpha,
    lnAlpha: clampedLn,
    estimatedLevel,
    timeoutSec,
    tags: Array.from(tags),
    tip,
  };
}

export type AdvancedKind = 'square' | 'sqrt' | 'cube' | 'percent' | 'power' | 'compound';

/**
 * Evaluates an Advanced skill problem (squares, square roots, cubes, percentages, powers, compound ops)
 * using frozen cognitive-load weights so Advanced progresses cleanly across Levels 1–100.
 */
export function evaluateAdvancedProblem(
  kind: AdvancedKind,
  a: number,
  b: number
): AdaptiveProblem {
  let eq = '';
  let answer = 0;
  let lnAlpha = 0.5;
  const tags: CognitiveTag[] = [];
  let tip: MentalTip = { headline: '', steps: [], takeaway: '' };

  if (kind === 'square') {
    answer = a * a;
    eq = `${a}²`;
    tags.push('adv_square');
    const ends5 = a % 10 === 5 ? 1 : 0;
    const d = digitCount(a);
    const hard = a > 12 && !ends5 ? 1 : 0;
    lnAlpha =
      0.1 +
      (a <= 12 ? 0.25 : 0.75 + Math.log(a) * 0.55) +
      (d >= 3 ? 0.65 : 0) +
      hard * 0.25 -
      ends5 * 0.45;

    if (ends5 && a >= 15) {
      const prefix = Math.floor(a / 10);
      tip = {
        headline: 'Squaring Numbers Ending in 5',
        steps: [
          `Take the leading digit(s) ${prefix} and multiply by the next integer (${prefix + 1}): ${prefix} × ${prefix + 1} = ${prefix * (prefix + 1)}.`,
          `Append 25 to the end → ${answer.toLocaleString()}.`,
        ],
        takeaway: `Any number ending in 5 squared always ends in 25 and starts with n(n + 1).`,
      };
    } else if (a > 12) {
      const base = Math.round(a / 10) * 10;
      const diff = Math.abs(a - base);
      const lo = a - diff;
      const hi = a + diff;
      tip = {
        headline: 'Difference-of-Squares Shortcut: n² = (n − d)(n + d) + d²',
        steps: [
          `Distance to nearest ten (${base}) is d = ${diff}.`,
          `Multiply the symmetric pair: ${lo} × ${hi} = ${(lo * hi).toLocaleString()}.`,
          `Add d² (${diff}² = ${diff * diff}): ${(lo * hi).toLocaleString()} + ${diff * diff} = ${answer.toLocaleString()}.`,
        ],
        takeaway: `Using n² = (n−d)(n+d) + d² turns every 2-digit square into a single clean multiplication.`,
      };
    } else {
      tip = {
        headline: 'Core Square Anchor',
        steps: [`${a}² = ${a} × ${a} = ${answer}.`],
        takeaway: `Memorizing squares up to 25² accelerates roots, products, and variance math.`,
      };
    }
  } else if (kind === 'sqrt') {
    const root = a;
    const sq = root * root;
    answer = root;
    eq = `√${sq}`;
    tags.push('adv_sqrt');
    lnAlpha = root <= 12 ? 0.35 : 0.75 + Math.log(root) * 0.58;
    const loTen = Math.floor(root / 10) * 10;
    const hiTen = loTen + 10;
    tip =
      root <= 12
        ? {
            headline: 'Core Square Root',
            steps: [`Recall ${root} × ${root} = ${sq}, so √${sq} = ${root}.`],
            takeaway: `Recognizing small perfect squares makes roots instantaneous.`,
          }
        : {
            headline: 'Bracket & Last-Digit Pinpoint',
            steps: [
              `Bracket between tens: ${loTen}² = ${loTen * loTen} and ${hiTen}² = ${hiTen * hiTen}, so the root is in the ${loTen}s.`,
              `Check the last digit of ${sq} (${sq % 10}) and compare to the midpoint (${loTen + 5}² = ${(loTen + 5) ** 2}).`,
              `Pinpoint √${sq} = ${root}.`,
            ],
            takeaway: `Every exact 2-digit square root is uniquely nailed by tens bracket + midpoint + units digit.`,
          };
  } else if (kind === 'cube') {
    answer = a * a * a;
    eq = `${a}³`;
    tags.push('adv_cube');
    lnAlpha = a <= 6 ? 0.65 + a * 0.14 : 1.15 + Math.log(a) * 0.85;
    tip = {
      headline: 'Two-Step Cube Decomposition',
      steps: [
        `First square ${a}: ${a}² = ${a * a}.`,
        `Multiply by ${a} again: ${a * a} × ${a} = ${answer.toLocaleString()}.`,
      ],
      takeaway: `Computing n² first then multiplying by n keeps every intermediate value small.`,
    };
  } else if (kind === 'percent') {
    // a% of b (constructed so result is exact integer)
    answer = Math.round((a * b) / 100);
    eq = `${a}% of ${b}`;
    tags.push('adv_percent');
    const nicePct = new Set([10, 20, 25, 50, 75, 5, 15]).has(a) ? 1 : 0;
    lnAlpha = 0.7 + digitCount(b) * 0.32 + (nicePct ? 0 : 0.65) + (a % 5 !== 0 ? 0.45 : 0);
    const tenPct = b / 10;
    tip =
      a === 25
        ? {
            headline: '25% = Divide by 4',
            steps: [`Halve ${b} → ${b / 2}, halve again → ${answer}.`],
            takeaway: `25% is always a double-halving.`,
          }
        : a === 50
          ? {
              headline: '50% = Divide by 2',
              steps: [`Half of ${b} is ${answer}.`],
              takeaway: `Use 50% as an anchor for 45%, 55%, and 75%.`,
            }
          : {
              headline: '10% / 1% Anchor Decomposition',
              steps: [
                `Find 10% of ${b} = ${tenPct} (and 1% = ${b / 100}).`,
                `Scale to ${a}%: ${a} × (${b} ÷ 100) = ${answer.toLocaleString()}.`,
              ],
              takeaway: `Remember percentage symmetry: ${a}% of ${b} equals ${b}% of ${a}—pick whichever is easier.`,
            };
  } else if (kind === 'power') {
    answer = Math.pow(a, b);
    eq = `${a}^${b}`;
    tags.push('adv_power');
    lnAlpha = 0.55 + b * 0.22 + (a > 2 ? 0.35 : 0);
    const chain: string[] = [];
    let cur = a;
    for (let p = 2; p <= b; p++) {
      cur *= a;
      chain.push(`${a}^${p} = ${cur.toLocaleString()}`);
    }
    tip = {
      headline: 'Iterative Power Doubling / Stepping',
      steps: [`Start at ${a}¹ = ${a} and step up:`, ...chain],
      takeaway: `Anchor on 2¹⁰ = 1,024 and 3⁴ = 81 so higher powers take just 1–2 multiplications.`,
    };
  } else {
    // compound: (a × b) + c or a² + b (here b encodes a small offset)
    const prod = a * b;
    const offset = Math.max(3, Math.min(49, a + b));
    answer = prod + offset;
    eq = `${a} × ${b} + ${offset}`;
    tags.push('adv_compound');
    lnAlpha = 0.85 + (digitCount(a) + digitCount(b)) * 0.36 + (a > 12 || b > 12 ? 0.55 : 0);
    tip = {
      headline: 'Order of Operations (Multiply, Then Fold In)',
      steps: [
        `Compute the product first: ${a} × ${b} = ${prod.toLocaleString()}.`,
        `Fold in the addition: ${prod.toLocaleString()} + ${offset} = ${answer.toLocaleString()}.`,
      ],
      takeaway: `Resolve the multiplicative term completely before adding the offset.`,
    };
  }

  const clampedLn = Math.max(0.25, lnAlpha);
  const alpha = Number(Math.exp(clampedLn).toFixed(2));
  const estimatedLevel = Number(mapLnAlphaToLevel('advanced', clampedLn).toFixed(1));
  const timeoutSec = computeTimeoutSeconds(alpha);
  const key = `adv:${kind}:${a}:${b}`;

  return {
    id: `${key}:${Math.random().toString(36).slice(2, 7)}`,
    key,
    skill: 'advanced',
    a,
    b,
    answer,
    eq,
    alpha,
    lnAlpha: clampedLn,
    estimatedLevel,
    timeoutSec,
    tags,
    tip,
  };
}
