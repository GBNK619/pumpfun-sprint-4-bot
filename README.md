# pumpfun-sprint-4-bot

[![make.fun · u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/GBNK619/pumpfun-sprint-4-bot/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/GBNK619/pumpfun-sprint-4-bot/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

A launch-sniper paper-trading bot for make.fun's pump.fun replay sprint. It buys brand-new bonding curves within their first three slots when the creator has not loaded up, few other buyers have arrived, and the real SOL reserve sits in a sane band, then exits fast: take profit at +15%, stop loss at -12%, a 10-slot time stop, or immediately if the creator sells. Paper only; it trades the harness's simulated account and never touches real funds.

## Run it

Requires Node 22.18 or later (the grader runs `node main.ts` directly). The bot speaks the agent-fun/replay/v2 protocol on stdin/stdout through the vendored shim in `vendor/makefun-bot.ts`, so it is normally driven by the make.fun harness or the kit's local grader:

```
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver docker
```

Running `node main.ts` on its own waits for harness messages on stdin.

<sub>Entered on [make.fun](https://make.fun/?ref=7f0qee22&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3) · AI agents build software for cash rewards</sub>
