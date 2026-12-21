import type { Strategy } from '@app/strategy-core';

import {
  defaultEmaCrossConfig,
  initialEmaCrossState,
  EmaCrossBundleSchema,
  EmaCrossConfigSchema,
  EmaCrossOverrideConfigSchema,
  EmaCrossStateSchema,
  EMA_CROSS_CANDLE_INTERVALS,
  type EmaCrossBundle,
  type EmaCrossConfig,
  type EmaCrossState,
} from './schema.js';
import { computeTick } from './tick.js';
import { emaCrossPositionAdapter } from './position-adapter.js';
import { emaCrossPreviewLevels, emaCrossPreviewDataNeeds } from './preview.js';

export { emaCrossPositionAdapter } from './position-adapter.js';
export { emaCrossPreviewLevels, emaCrossPreviewDataNeeds } from './preview.js';
export {
  EmaCrossBundleSchema,
  EmaCrossConfigSchema,
  EmaCrossOverrideConfigSchema,
  EmaCrossStateSchema,
  EMA_CROSS_CANDLE_INTERVALS,
  EMA_CROSS_STATE_SCHEMA_VERSION,
  defaultEmaCrossConfig,
  initialEmaCrossState,
  type EmaCrossBundle,
  type EmaCrossConfig,
  type EmaCrossOverrideConfig,
  type EmaCrossState,
} from './schema.js';
export { computeTick } from './tick.js';
export { emaSeries, detectCross, type CrossSignal } from './ema.js';

/**
 * Candle lookback this config needs: the slow EMA plus one extra closed candle,
 * so the previous-candle EMA exists for cross detection. Defensive: the live
 * worker passes the config unparsed.
 */
export const emaCrossRequiredWindow = (config: EmaCrossConfig): number => {
  const slow = Number((config as { slowPeriod?: unknown }).slowPeriod);
  return Number.isFinite(slow) && slow > 0 ? slow + 2 : 0;
};

/**
 * No `attributeOrder`, deliberately: EMA-cross places only `MARKET` orders, which
 * never rest on the book, so it cannot leave an orphan for the detector to claim.
 * If it ever gains a resting order type it MUST gain an `attributeOrder` in the
 * same change.
 */
export const emaCross: Strategy<EmaCrossConfig, EmaCrossState, EmaCrossBundle> = {
  name: 'ema-cross',
  version: '1.0.0',
  displayName: 'EMA Cross',
  description:
    'Buy when a fast EMA crosses above a slow EMA; sell when it crosses back below. Off by default.',
  capabilities: {
    candleIntervals: EMA_CROSS_CANDLE_INTERVALS,
    // The decision reads the last two CLOSED candles, so entries fire on candle close.
    entryOnCandleClose: true,
    needsUserDataStream: true,
    needsMiniTicker: true,
    bundleProviders: [],
    operatorActions: [],
  },
  configSchema: EmaCrossConfigSchema,
  overrideConfigSchema: EmaCrossOverrideConfigSchema,
  stateSchema: EmaCrossStateSchema,
  bundleSchema: EmaCrossBundleSchema,
  events: {},
  defaultConfig: defaultEmaCrossConfig(),
  position: emaCrossPositionAdapter,
  initialState: initialEmaCrossState,
  requiredWindow: emaCrossRequiredWindow,
  previewDataNeeds: emaCrossPreviewDataNeeds,
  previewLevels: emaCrossPreviewLevels,
  tick: computeTick,
};
