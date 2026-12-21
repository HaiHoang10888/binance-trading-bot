import { Decimal } from '@app/money';

/**
 * Exponential moving average series over `closes`, seeded with the SMA of the
 * first `period` values. Returns one value per input from index `period - 1`
 * on (so `result.length === closes.length - period + 1`), or `[]` when there is
 * too little history. Pure Decimal math.
 */
export const emaSeries = (closes: readonly Decimal[], period: number): Decimal[] => {
  if (!Number.isInteger(period) || period < 1 || closes.length < period) return [];
  const k = new Decimal(2).div(period + 1);
  let ema = closes
    .slice(0, period)
    .reduce((a, c) => a.add(c), new Decimal(0))
    .div(period);
  const out: Decimal[] = [ema];
  for (let i = period; i < closes.length; i++) {
    const c = closes[i] as Decimal;
    ema = c.mul(k).add(ema.mul(new Decimal(1).sub(k)));
    out.push(ema);
  }
  return out;
};

export type CrossSignal = 'up' | 'down' | 'none';

/**
 * Compare fast vs slow EMA on the last two closed candles. `up`: fast was at or
 * below slow and is now above. `down`: fast was at or above slow and is now
 * below. `none` when there is too little history for both EMAs to have two points.
 */
export const detectCross = (
  closes: readonly Decimal[],
  fastPeriod: number,
  slowPeriod: number,
): CrossSignal => {
  const fast = emaSeries(closes, fastPeriod);
  const slow = emaSeries(closes, slowPeriod);
  if (fast.length < 2 || slow.length < 2) return 'none';
  const fNow = fast[fast.length - 1] as Decimal;
  const fPrev = fast[fast.length - 2] as Decimal;
  const sNow = slow[slow.length - 1] as Decimal;
  const sPrev = slow[slow.length - 2] as Decimal;
  if (fPrev.lte(sPrev) && fNow.gt(sNow)) return 'up';
  if (fPrev.gte(sPrev) && fNow.lt(sNow)) return 'down';
  return 'none';
};
