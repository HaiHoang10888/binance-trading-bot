// Operator guidance for the EMA Cross config table, keyed by the field path the
// generator emits. Keys must match the schema's leaves exactly.
import type { FieldNotes } from '@app/contracts';

export const emaCrossNotes: FieldNotes = {
  enabled: {
    when: 'Leave off until you have backtested the settings on the coin you intend to trade. Turn it on when you want the profile to buy and sell on crossovers by itself.',
    expect:
      'Off, the profile does nothing at all — no buys, no sells, no stop. On, it buys when the fast average crosses above the slow one and sells when it crosses back.',
  },
  candleInterval: {
    when: 'Pick the chart timeframe whose swings you want to follow. `1h` reacts within hours; `4h` and `1d` ignore short noise and trade far less.',
    expect:
      'Shorter intervals cross more often, so you get more trades, more fees and more false signals in a sideways market. Longer intervals trade rarely and react late, so a trend is already well under way when you enter.',
  },
  fastPeriod: {
    when: 'Lower it to enter sooner after a turn, raise it to wait for a steadier move. It must stay shorter than the slow period.',
    expect:
      'The fast average hugs price. A small value crosses often and whipsaws in choppy markets; a larger value crosses less often but confirms a move later. It is counted in candles, so `9` on `1h` is about nine hours.',
  },
  slowPeriod: {
    when: 'Raise it to follow only longer trends, lower it to follow shorter ones. It must stay longer than the fast period.',
    expect:
      'The slow average is the baseline the fast one has to beat. Widening the gap between the two makes crossovers rarer and more deliberate; narrowing it makes them frequent and noisy.',
  },
  buyQuote: {
    when: 'Set it to the amount you are comfortable putting into a single entry. It must be at least the exchange minimum order size for the pair.',
    expect:
      'Each entry spends this much of the quote currency (for example USDT). If the account has less free cash than this, the buy is skipped rather than shrunk, so the profile can look idle when the wallet is short.',
  },
  stopLossPct: {
    when: 'Tighten it if you want losses cut quickly; loosen it if normal swings keep stopping you out. Set `0` only if you want the crossover exit to be the only way out.',
    expect:
      'If price falls this far below your average entry, the whole position is sold at market and the profile will not re-enter on that same candle. It is checked while the bot is running and is not an order resting on the exchange, so it does not protect you while the bot is down.',
  },
  exitOnCrossDown: {
    when: 'Leave it on to ride a trend and leave when it turns. Turn it off only if you want the stop loss to be the sole exit.',
    expect:
      'On, the whole position is sold when the fast average crosses back below the slow one. Off, the position is held until the stop loss fires, which can mean sitting through a long decline if the stop is loose or disabled.',
  },
};
