import { Decimal } from '@app/money';
import { log, metric } from '@app/strategy-core';
import type { Decision, LogEntry, TickInput, TickOutput } from '@app/strategy-core';

import type { EmaCrossBundle, EmaCrossConfig, EmaCrossState } from './schema.js';
import { detectCross } from './ema.js';
import { emaCrossClientOrderId } from './client-order-id.js';

type EmaCrossInput = TickInput<EmaCrossConfig, EmaCrossState, EmaCrossBundle>;
type EmaCrossOutput = TickOutput<EmaCrossState>;

/** Tolerant decimal parse — the live worker passes RAW (unparsed) config. */
const dec = (v: unknown, fallback: string): Decimal => {
  try {
    return new Decimal(typeof v === 'string' ? v : fallback);
  } catch {
    return new Decimal(fallback);
  }
};
const intField = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/** Floor `qty` to a whole multiple of `step` (Binance LOT_SIZE). step<=0 → qty. */
const floorToStep = (qty: Decimal, step: Decimal): Decimal =>
  step.lte(0) ? qty : qty.div(step).floor().mul(step);

export type EmaCrossReason =
  | 'disabled'
  | 'warming-up'
  | 'no-cross'
  | 'already-held'
  | 'not-held'
  | 'exit-disabled'
  | 'no-quote'
  | 'below-min'
  | 'entry'
  | 'exit'
  | 'stop-loss'
  | 'stopped-this-candle';

/**
 * One EMA-cross tick. Evaluates the last two CLOSED candles: a fast-over-slow
 * cross while flat emits a MARKET BUY sized from `buyQuote`; a slow-over-fast
 * cross while held emits a MARKET SELL of the whole position. Pure: Decimal math,
 * no I/O. MARKET-only, so it never leaves a resting order behind.
 */
export const computeTick = (input: EmaCrossInput): EmaCrossOutput => {
  const { market, config, state, account, profile } = input;
  const symbol = market.symbol;
  const price = new Decimal(market.currentPrice);
  const heldQty = state.heldQuantity ? dec(state.heldQuantity, '0') : new Decimal(0);
  const filters = market.symbolInfo.filters;
  const step = dec(filters.stepSize, '0');
  const minQty = dec(filters.minQty, '0');
  const minNotional = dec(filters.minNotional, '0');

  const interval = config.candleInterval ?? '1h';
  const closed = (market.candlesByInterval[interval] ?? []).filter((c) => c.isClosed);
  const closes = closed.map((c) => dec(c.close, '0'));
  const fastPeriod = intField(config.fastPeriod, 9);
  const slowPeriod = intField(config.slowPeriod, 21);
  const lastClose = closed[closed.length - 1];
  const candleCloseMs = lastClose ? lastClose.closeTimeMs : 0;

  const decisions: Decision[] = [];
  const logs: LogEntry[] = [];
  const done = (reason: EmaCrossReason): EmaCrossOutput => ({
    nextState: state,
    decisions,
    logs,
    metrics: [metric('ema-cross.decision', { symbol, reason })],
  });

  if (config.enabled !== true) return done('disabled');

  const held = heldQty.gt(0) && heldQty.gte(minQty);

  // Stop-loss first: it must fire even while the EMAs are still warming up. A
  // software stop on the live price; needs a recorded average entry to measure from.
  const stopPct = dec(config.stopLossPct, '0');
  const avgEntry = state.avgEntryPrice ? dec(state.avgEntryPrice, '0') : new Decimal(0);
  if (
    held &&
    stopPct.gt(0) &&
    avgEntry.gt(0) &&
    price.gt(0) &&
    price.lte(avgEntry.mul(new Decimal(1).sub(stopPct)))
  ) {
    const qty = floorToStep(heldQty, step);
    if (qty.gt(0) && qty.gte(minQty) && qty.mul(price).gte(minNotional)) {
      decisions.push({
        type: 'place-order',
        intent: {
          symbol,
          side: 'SELL',
          reason: 'ema-cross-stop',
          clientOrderId: emaCrossClientOrderId(profile.id, symbol, candleCloseMs, 'SELL', 'stop'),
        },
        params: { type: 'MARKET', quantity: qty.toString() },
      });
      logs.push(
        log('warn', 'ema-cross: stop-loss hit, selling', {
          symbol,
          quantity: qty.toString(),
          avgEntryPrice: avgEntry.toString(),
          price: price.toString(),
        }),
      );
      return {
        nextState: { ...state, stopCandleCloseMs: candleCloseMs },
        decisions,
        logs,
        metrics: [
          metric('ema-cross.decision', { symbol, reason: 'stop-loss' satisfies EmaCrossReason }),
        ],
      };
    }
  }

  if (closes.length < slowPeriod + 1) return done('warming-up');
  const signal = detectCross(closes, fastPeriod, slowPeriod);

  if (signal === 'up') {
    if (held) return done('already-held');
    // The cross that just stopped us out is still "standing" until the next candle closes; don't buy straight back into it.
    if (state.stopCandleCloseMs === candleCloseMs) return done('stopped-this-candle');
    const bal = account.balances[market.symbolInfo.quoteAsset];
    const free = bal ? bal.free : new Decimal(0);
    const spend = Decimal.min(dec(config.buyQuote, '0'), free);
    if (price.lte(0)) return done('below-min');
    const qty = floorToStep(spend.div(price), step);
    if (qty.lte(0) || qty.lt(minQty) || qty.mul(price).lt(minNotional)) {
      return done(free.lt(dec(config.buyQuote, '0')) ? 'no-quote' : 'below-min');
    }
    decisions.push({
      type: 'place-order',
      intent: {
        symbol,
        side: 'BUY',
        reason: 'ema-cross-entry',
        clientOrderId: emaCrossClientOrderId(profile.id, symbol, candleCloseMs, 'BUY'),
      },
      params: { type: 'MARKET', quantity: qty.toString() },
    });
    logs.push(
      log('info', 'ema-cross: fast EMA crossed above slow, buying', {
        symbol,
        quantity: qty.toString(),
      }),
    );
    return done('entry');
  }

  if (signal === 'down') {
    if (!held) return done('not-held');
    if (config.exitOnCrossDown === false) return done('exit-disabled');
    const qty = floorToStep(heldQty, step);
    if (qty.lte(0) || qty.lt(minQty) || qty.mul(price).lt(minNotional)) return done('below-min');
    decisions.push({
      type: 'place-order',
      intent: {
        symbol,
        side: 'SELL',
        reason: 'ema-cross-exit',
        clientOrderId: emaCrossClientOrderId(profile.id, symbol, candleCloseMs, 'SELL'),
      },
      params: { type: 'MARKET', quantity: qty.toString() },
    });
    logs.push(
      log('info', 'ema-cross: fast EMA crossed below slow, selling', {
        symbol,
        quantity: qty.toString(),
      }),
    );
    return done('exit');
  }

  return done('no-cross');
};
