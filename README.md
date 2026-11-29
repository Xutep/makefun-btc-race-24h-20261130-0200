# makefun-btc-race-24h-20261130-0200

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Xutep/makefun-btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Xutep/makefun-btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Breakout rider: a long-only BTC trading bot for make.fun's "Race a BTC trading bot live for 24 hours" bounty ($100 in USDC). It sits in cash through the chop, buys the day's genuine breakouts in full size — a close above every high of the last three hours, already up 0.6% on the hour — then rides them with a 3% take-profit, a 1% trailing stop and a 1.5% hard stop. A full-size round trip costs ~44 bps in fee, slippage and impact while the median 1-minute bar moves ~7 bps, so it trades rarely and only on moves big enough to pay. In the last hour, if no buy has ever filled, it buys once so the entry is never blank.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 over stdin/stdout (see `vendor/makefun-bars.ts`, a byte-identical copy of the kit's SDK shim). Node 22+, standard library only, no dependencies, no network, no clock — every decision is a pure function of the bars seen so far, so two runs agree byte for byte.

---

<sub>Entered on [make.fun](https://make.fun/?ref=xutep&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
