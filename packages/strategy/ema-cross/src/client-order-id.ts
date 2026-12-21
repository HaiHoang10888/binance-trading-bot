import { assertClientOrderId, djb2Hex } from '@app/strategy-core';

/**
 * Deterministic clientOrderId for an EMA-cross trade. Folds the triggering
 * candle's close time + side so a retried tick on the same candle coalesces at
 * Binance rather than double-placing. `ec` = ema-cross.
 */
export const emaCrossClientOrderId = (
  profileId: string,
  symbol: string,
  candleCloseMs: number,
  side: 'BUY' | 'SELL',
  kind: 'cross' | 'stop' = 'cross',
): string =>
  assertClientOrderId(
    `ec-${djb2Hex(`${profileId}|${symbol}|${candleCloseMs}|${side}${kind === 'stop' ? '|stop' : ''}`)}-${side === 'BUY' ? 'b' : 's'}`,
  );
