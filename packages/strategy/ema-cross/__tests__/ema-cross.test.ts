import { describe, expect, it } from 'vitest';
import { Decimal } from '@app/money';
import type { TickInput } from '@app/strategy-core';
import { detectCross, emaSeries } from '../src/ema.js';
import { computeTick } from '../src/tick.js';
import {
  defaultEmaCrossConfig,
  initialEmaCrossState,
  type EmaCrossBundle,
  type EmaCrossConfig,
  type EmaCrossState,
} from '../src/schema.js';

const d = (xs: number[]): Decimal[] => xs.map((x) => new Decimal(x));

describe('emaSeries', () => {
  it('is empty on too little history and seeds with the SMA', () => {
    expect(emaSeries(d([1, 2]), 3)).toEqual([]);
    expect(emaSeries(d([1, 2, 3]), 3).map(String)).toEqual(['2']);
    expect(emaSeries(d([1, 2, 3, 4]), 3).length).toBe(2);
  });
});

// fast=2, slow=3 for readable series.
const down = [10, 9, 8, 7, 6, 5];
describe('detectCross', () => {
  it('detects up, down and none', () => {
    expect(detectCross(d([...down, 20]), 2, 3)).toBe('up');
    expect(detectCross(d([10, 11, 12, 13, 14, 5]), 2, 3)).toBe('down');
    expect(detectCross(d(down), 2, 3)).toBe('none');
    expect(detectCross(d([1, 2]), 2, 3)).toBe('none');
  });
});

type In = TickInput<EmaCrossConfig, EmaCrossState, EmaCrossBundle>;
const mk = (
  closes: number[],
  over: {
    config?: Partial<EmaCrossConfig>;
    held?: string | null;
    avg?: string | null;
    stopMs?: number | null;
    free?: string;
    minNotional?: string;
  } = {},
): In =>
  ({
    clock: { nowMs: () => 0 },
    rng: { next: () => 0 },
    trigger: { kind: 'candle-close', interval: '1h', openTimeMs: 0 },
    profile: {
      id: 'p1',
      userId: 'u',
      binanceMode: 'test',
      status: 'running',
      strategyVersion: '1.0.0',
    },
    config: {
      ...defaultEmaCrossConfig(),
      enabled: true,
      stopLossPct: '0.1',
      fastPeriod: 2,
      slowPeriod: 3,
      buyQuote: '100',
      ...over.config,
    },
    state: {
      ...initialEmaCrossState(),
      heldQuantity: over.held ?? null,
      avgEntryPrice: over.avg ?? null,
      stopCandleCloseMs: over.stopMs ?? null,
    },
    account: {
      readable: true,
      balances: { USDT: { free: new Decimal(over.free ?? '1000'), locked: new Decimal(0) } },
    },
    market: {
      symbol: 'BTCUSDT',
      currentPrice: String(closes[closes.length - 1]),
      symbolInfo: {
        symbol: 'BTCUSDT',
        baseAsset: 'BTC',
        quoteAsset: 'USDT',
        filters: {
          stepSize: '0.01',
          minQty: '0.01',
          minNotional: over.minNotional ?? '5',
          tickSize: '0.01',
        },
      },
      candlesByInterval: {
        '1h': closes.map((c, i) => ({
          openTimeMs: i * 1000,
          closeTimeMs: i * 1000 + 999,
          open: String(c),
          high: String(c),
          low: String(c),
          close: String(c),
          volume: '1',
          isClosed: true,
        })),
      },
    },
  }) as unknown as In;

describe('computeTick', () => {
  it('buys on a bullish cross while flat', () => {
    const out = computeTick(mk([...down, 20]));
    const o = out.decisions.find((x) => x.type === 'place-order');
    expect(o).toMatchObject({ params: { type: 'MARKET', quantity: '5' }, intent: { side: 'BUY' } });
  });
  it('does not buy when already held', () => {
    expect(computeTick(mk([...down, 20], { held: '1' })).decisions).toEqual([]);
  });
  it('sells the whole position on a bearish cross', () => {
    const out = computeTick(mk([10, 11, 12, 13, 14, 5], { held: '2' }));
    expect(out.decisions[0]).toMatchObject({ params: { quantity: '2' }, intent: { side: 'SELL' } });
  });
  it('holds on exit when exitOnCrossDown is off, or when not held', () => {
    expect(
      computeTick(mk([10, 11, 12, 13, 14, 5], { held: '2', config: { exitOnCrossDown: false } }))
        .decisions,
    ).toEqual([]);
    expect(computeTick(mk([10, 11, 12, 13, 14, 5])).decisions).toEqual([]);
  });
  it('stays inert when disabled, warming up, or with no cross', () => {
    expect(computeTick(mk([...down, 20], { config: { enabled: false } })).decisions).toEqual([]);
    expect(computeTick(mk([1, 2, 3])).decisions).toEqual([]);
    expect(computeTick(mk(down)).decisions).toEqual([]);
  });
  it('skips an order below min notional or without cash', () => {
    expect(computeTick(mk([...down, 20], { minNotional: '1000' })).decisions).toEqual([]);
    expect(computeTick(mk([...down, 20], { free: '0' })).decisions).toEqual([]);
  });
  it('uses the same clientOrderId for the same candle (retry-safe)', () => {
    const a = computeTick(mk([...down, 20])).decisions[0];
    const b = computeTick(mk([...down, 20])).decisions[0];
    expect(a).toEqual(b);
  });

  describe('stop-loss', () => {
    // flat/no-cross series ending at 90 -> price 90.
    const flat = [90, 90, 90, 90, 90, 90];
    it('sells at market when price is at or below entry minus the stop', () => {
      const out = computeTick(mk(flat, { held: '2', avg: '100' }));
      expect(out.decisions[0]).toMatchObject({
        params: { type: 'MARKET', quantity: '2' },
        intent: { side: 'SELL', reason: 'ema-cross-stop' },
      });
      expect(out.nextState.stopCandleCloseMs).toBe(5999);
    });
    it('fires even before the EMAs have warmed up', () => {
      expect(computeTick(mk([90], { held: '2', avg: '100' })).decisions).toHaveLength(1);
    });
    it('holds above the stop, when disabled, or with no recorded entry', () => {
      expect(computeTick(mk(flat, { held: '2', avg: '95' })).decisions).toEqual([]);
      expect(
        computeTick(mk(flat, { held: '2', avg: '100', config: { stopLossPct: '0' } })).decisions,
      ).toEqual([]);
      expect(computeTick(mk(flat, { held: '2', avg: null })).decisions).toEqual([]);
    });
    it('does not trigger when flat, or when the order would be below min notional', () => {
      expect(computeTick(mk(flat, { avg: '100' })).decisions).toEqual([]);
      expect(
        computeTick(mk(flat, { held: '2', avg: '100', minNotional: '1000' })).decisions,
      ).toEqual([]);
    });
    it('uses a different clientOrderId than a cross exit on the same candle', () => {
      const stop = computeTick(mk(flat, { held: '2', avg: '100' })).decisions[0] as any;
      const cross = computeTick(mk([10, 11, 12, 13, 14, 5], { held: '2' })).decisions[0] as any;
      expect(stop.intent.clientOrderId).not.toBe(cross.intent.clientOrderId);
    });
    it('does not re-buy on the cross that is still standing on the stop candle', () => {
      const closes = [...down, 20];
      expect(computeTick(mk(closes, { stopMs: 6999 })).decisions).toEqual([]);
      expect(computeTick(mk(closes, { stopMs: 1 })).decisions).toHaveLength(1);
    });
  });
});
