import type { PreviewInput, PreviewModel, PreviewRow } from '@app/strategy-core';

import type { EmaCrossConfig, EmaCrossState } from './schema.js';

const intOr = (raw: unknown, fallback: number): number => {
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) && n >= 1 ? n : fallback;
};

/**
 * Pre-trade view. EMA-cross acts on an indicator crossover, not a price level, so
 * no row carries a price or arms a price trigger. Reads the config DEFENSIVELY.
 */
export const emaCrossPreviewLevels = (
  input: PreviewInput<EmaCrossConfig, EmaCrossState>,
): PreviewModel => {
  const c = input.config as {
    fastPeriod?: unknown;
    slowPeriod?: unknown;
    candleInterval?: unknown;
    buyQuote?: unknown;
    exitOnCrossDown?: unknown;
    stopLossPct?: unknown;
  };
  const fast = intOr(c.fastPeriod, 9);
  const slow = intOr(c.slowPeriod, 21);
  const interval = typeof c.candleInterval === 'string' ? c.candleInterval : '1h';
  const rows: PreviewRow[] = [
    {
      code: 'entry-rule',
      label: 'Entry',
      tone: 'entry',
      note: `Buy ${typeof c.buyQuote === 'string' ? c.buyQuote : ''} quote when the ${fast}-EMA crosses above the ${slow}-EMA on ${interval} candles.`,
    },
  ];
  if (c.exitOnCrossDown !== false) {
    rows.push({
      code: 'exit-rule',
      label: 'Exit',
      tone: 'sell',
      note: `Sell everything when the ${fast}-EMA crosses back below the ${slow}-EMA.`,
    });
  }
  if (typeof c.stopLossPct === 'string' && Number(c.stopLossPct) > 0) {
    rows.push({
      code: 'stop-rule',
      label: 'Stop-loss',
      tone: 'stop',
      note: `Sell at market if price falls ${(Number(c.stopLossPct) * 100).toString()}% below your average entry (checked on price updates while the bot runs).`,
    });
  }
  return { sections: [{ title: 'EMA cross', rows }] };
};

/** Needs no history beyond the tick window. */
export const emaCrossPreviewDataNeeds = (
  _config: EmaCrossConfig,
): readonly { readonly interval: string; readonly frames: number }[] => [];
