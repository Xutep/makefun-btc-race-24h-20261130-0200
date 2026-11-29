// Breakout rider: a long-only BTC bot for agent-fun/bars-replay/v1.
//
// Idea, in one line: sit in cash through the chop, buy the one or two
// genuine breakouts of the day in full size, ride them with a trailing
// stop, and never give a winning trade back.
//
// Why this shape: a full-size round trip on this pool costs about
// 44 bps in fee, slippage and price impact, while the median 1-minute
// bar moves ~7 bps. Anything that trades every wiggle — EMA crosses,
// RSI flips, Bollinger fades — pays the round trip many times a day and
// bleeds. The moves that pay are the rare ones: a close that prints
// above every high of the last three hours *and* is already up
// 0.6% on the hour. Those are the recoveries and runs that carry a
// whole session. So the bot only ever enters on that double
// confirmation, then exits on whichever comes first: +3% over its
// cost (take profit), a 1% pullback from the best close since entry
// (trailing stop), or a 1.5% fall under its entry close (hard stop).
// A position is always all-in or flat: one symbol, one position, no
// scaling, no second-guessing.
//
// The guardrail wants at least one trade, and a day with no breakout
// at all would leave the bot flat with none. So in the last hour, if
// no buy has ever filled, it buys once at full size and holds to the
// flatten: a small lottery ticket is worth more than a blank row.
//
// Determinism: every decision is a pure function of the bars seen so
// far (float64 closes/highs, exact bigint money from the shim). No
// clock, no environment, no randomness — the two graded executions
// must agree byte for byte, so they will.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

/** Bars of history a breakout must clear: the last three hours. */
const LOOKBACK_BARS = 180;
/** Bars over which the momentum confirmation is measured: one hour. */
const MOMENTUM_BARS = 60;
/** The 60-minute return a breakout close must already carry: +0.6%. */
const MOMENTUM_MIN = 0.006;
/** Take profit: the position worth 103% of what it cost. */
const TAKE_PROFIT_NUM = 103n;
const TAKE_PROFIT_DEN = 100n;
/** Trailing stop: sell once the close falls 1% under the best close since entry. */
const TRAIL_KEEP = 0.99;
/** Hard stop: sell once the close falls 1.5% under the entry close. */
const STOP_KEEP = 0.985;
/** Slippage cap on every order: 1% past the close it was decided on. */
const MAX_SLIPPAGE_BPS = 100;
/** First batch of the last hour: the fallback buy may fire from here. */
const FALLBACK_SEQ = 1380;
/** Last batch a fallback buy may be decided on (its fill needs a bar after it). */
const FALLBACK_LAST_SEQ = 1437;

interface Series {
  /** Closes, oldest first, one per bar the symbol has printed. */
  closes: number[];
  /** Highs of every bar *before* the one being answered. */
  highs: number[];
  /** Best close since the current position was entered (0 while flat). */
  peak: number;
  /** Close the current position was entered on (0 while flat). */
  entry: number;
}

const series = new Map<string, Series>();
/** Whether any buy of ours has ever filled in this run. */
let everBought = false;

function seriesFor(symbol: string): Series {
  let s = series.get(symbol);
  if (s === undefined) {
    s = { closes: [], highs: [], peak: 0, entry: 0 };
    series.set(symbol, s);
  }
  return s;
}

/**
 * Fold one bar in and say whether it breaks out: its close clears every
 * high of the last LOOKBACK_BARS bars and it is already up at least
 * MOMENTUM_MIN over the last MOMENTUM_BARS bars. The bar's own high
 * joins the window only after the test, so a close can clear it.
 */
function breaksOut(s: Series, bar: Bar): boolean {
  const close = Number(bar.c);
  if (s.closes.length < MOMENTUM_BARS || s.highs.length < LOOKBACK_BARS) return false;
  const hourAgo = s.closes[s.closes.length - MOMENTUM_BARS];
  if (close / hourAgo! - 1 <= MOMENTUM_MIN) return false;
  let top = -Infinity;
  for (let i = s.highs.length - LOOKBACK_BARS; i < s.highs.length; i++) {
    if (s.highs[i]! > top) top = s.highs[i]!;
  }
  return close > top;
}

function pushBar(s: Series, bar: Bar): void {
  s.closes.push(Number(bar.c));
  s.highs.push(Number(bar.h));
}

await runBars({
  onBatch(state: BarsState, batch) {
    for (const fill of batch.fills) {
      if (fill.side === 'buy' && fill.status === 'filled') everBought = true;
    }

    const breakout = new Set<string>();
    for (const bar of batch.bars) {
      const s = seriesFor(bar.symbol);
      if (breaksOut(s, bar)) breakout.add(bar.symbol);
      pushBar(s, bar);
    }
    if (state.warmingUp) return [];

    const { caps, fees } = state.hello;
    const orders: (SellInput | BuyInput)[] = [];

    for (const { symbol } of state.hello.symbols) {
      if (orders.length >= caps.max_orders_per_bar) break;
      const s = seriesFor(symbol);
      const held = state.positions.get(symbol);
      const close = state.close(symbol);
      if (close === null) continue;
      const closeNum = Number(close);

      if (held !== undefined) {
        // Exit on whichever comes first: take profit, trailing stop, hard stop.
        if (s.entry === 0) s.entry = closeNum;
        if (closeNum > s.peak) s.peak = closeNum;
        const value = state.value(symbol, held.qty);
        const takeProfit = value * TAKE_PROFIT_DEN >= held.cost * TAKE_PROFIT_NUM;
        const trailedOff = s.peak > 0 && closeNum <= s.peak * TRAIL_KEEP;
        const stoppedOut = s.entry > 0 && closeNum <= s.entry * STOP_KEEP;
        if (takeProfit || trailedOff || stoppedOut) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          s.peak = 0;
          s.entry = 0;
        }
        continue;
      }

      // Flat: enter on a confirmed breakout, or — in the last hour, if
      // nothing has ever filled — buy once so the entry is not blank.
      const fallback = state.seq >= FALLBACK_SEQ && state.seq <= FALLBACK_LAST_SEQ && !everBought;
      if (breakout.has(symbol) || fallback) {
        let stake = state.cash;
        const byWeight = state.weightRoom(symbol);
        if (byWeight < stake) stake = byWeight;
        if (stake <= 0n || stake < BigInt(fees.min_notional_quote_units)) continue;
        orders.push({ side: 'buy', symbol, notional_quote_units: stake, max_slippage_bps: MAX_SLIPPAGE_BPS });
        s.entry = closeNum;
        s.peak = closeNum;
      }
    }
    return orders;
  },
});
