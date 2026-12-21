import { z } from 'zod';
import { decimalString } from '@app/contracts';

/** Candle intervals this strategy reads; the operator-pickable subset. */
export const EMA_CROSS_CANDLE_INTERVALS = ['5m', '15m', '30m', '1h', '4h', '1d'] as const;

/**
 * EMA-cross config. Buy when the fast EMA crosses ABOVE the slow EMA on the last
 * closed candle; sell the whole position when it crosses back BELOW. `enabled`
 * defaults FALSE so the strategy is inert until the operator has backtested it.
 */
export const EmaCrossConfigSchema = z
  .object({
    enabled: z
      .boolean()
      .default(false)
      .describe('Master switch. Off by default; turn on only after backtesting.'),
    candleInterval: z
      .enum(EMA_CROSS_CANDLE_INTERVALS)
      .default('1h')
      .describe('Candle interval the EMAs are computed on.'),
    fastPeriod: z
      .number()
      .int()
      .min(2)
      .max(200)
      .default(9)
      .describe('Fast EMA length, in candles. Must be shorter than the slow EMA.'),
    slowPeriod: z
      .number()
      .int()
      .min(3)
      .max(400)
      .default(21)
      .describe('Slow EMA length, in candles. Must be longer than the fast EMA.'),
    buyQuote: decimalString('buyQuote must be a positive decimal', { gt: 0 })
      .default('50')
      .describe('@ui:price Quote amount (e.g. USDT) to spend on each entry.'),
    stopLossPct: decimalString('stopLossPct must be in [0, 1)', { gte: 0, lt: 1 })
      .default('0.05')
      .describe(
        '@ui:percent-of Sell the whole position at market once price falls this far below your average entry. 5 means a 5% stop. 0 disables the stop. Checked on each price update while the bot is running; it is not an exchange-side order.',
      ),
    exitOnCrossDown: z
      .boolean()
      .default(true)
      .describe('Sell the whole position when the fast EMA crosses back below the slow EMA.'),
  })
  .refine((c) => c.fastPeriod < c.slowPeriod, {
    message: 'fastPeriod must be shorter than slowPeriod',
    path: ['fastPeriod'],
  });
export type EmaCrossConfig = z.infer<typeof EmaCrossConfigSchema>;

/** Only the on/off switch and sizing may differ per symbol. */
export const EmaCrossOverrideConfigSchema = z
  .object({ buyQuote: EmaCrossConfigSchema.shape.buyQuote })
  .partial()
  .strict();
export type EmaCrossOverrideConfig = z.infer<typeof EmaCrossOverrideConfigSchema>;

export const EMA_CROSS_STATE_SCHEMA_VERSION = '1.0.0';

/** Persisted per-(profile, symbol) state: just the held position. */
export const EmaCrossStateSchema = z.object({
  schemaVersion: z.literal(EMA_CROSS_STATE_SCHEMA_VERSION),
  avgEntryPrice: z.string().nullable(),
  heldQuantity: z.string().nullable(),
  /** Close time (ms) of the candle on which a stop-loss fired; blocks re-entry on that same candle's still-standing cross. Optional so rows stored before the stop existed still parse. */
  stopCandleCloseMs: z.number().int().nullable().optional(),
});
export type EmaCrossState = z.infer<typeof EmaCrossStateSchema>;

/** EMA-cross reads no per-tick bundle. */
export const EmaCrossBundleSchema = z.object({});
export type EmaCrossBundle = z.infer<typeof EmaCrossBundleSchema>;

export const initialEmaCrossState = (): EmaCrossState => ({
  schemaVersion: EMA_CROSS_STATE_SCHEMA_VERSION,
  avgEntryPrice: null,
  heldQuantity: null,
  stopCandleCloseMs: null,
});

/** Schema-valid seed config for the create-profile wizard (inert: enabled off). */
export const defaultEmaCrossConfig = (): EmaCrossConfig => EmaCrossConfigSchema.parse({});
