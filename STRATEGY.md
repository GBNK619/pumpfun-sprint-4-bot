# Strategy

Paper-only launch sniper for the pump.fun 6-hour replay sprint. No real
funds, no live orders: the bot only answers the harness's simulated batches.

## Entry

Buy a coin only while it is still brand new and uncrowded:

- Age at most 3 slots since its CreateEvent.
- Creator's own buy at most 2.5 SOL. A creator who already holds a big bag
  is the most likely next seller, and the exit rule below treats a creator
  sell as an immediate exit anyway.
- At most 3 distinct non-creator buyers so far.
- `real_quote_reserves` between 0.3 and 30 SOL. The band is deliberately on
  the real reserve, which starts at 0 and grows with buys. The virtual
  reserve starts at exactly 30 SOL and only grows, so a virtual band capped
  at 30 matches nothing and the bot would never trade. (An earlier entry
  learned this the hard way with zero fills.)

## Sizing

0.10 SOL per trade, capped by the harness limit of 1% of the mint's real
reserve (`state.maxBuyLamports`). When the cap pushes the size below
0.01 SOL the trade is skipped, because the guardrails only count round
trips of at least 0.01 SOL across at least 20 distinct mints. In practice
that means entries need roughly 1 SOL or more of real reserve to count,
even though the filter band starts at 0.3 SOL. The position cap (5 open)
and per-batch order cap (16) come from the hello message, not constants,
so the bot stays inside whatever caps the harness announces.

## Exit

Checked every batch against the latest mark (tokens valued at the curve's
virtual reserves, the correct pair for pricing):

- Take profit at +15% over cost (fees included in cost).
- Stop loss at -12%.
- Hard time stop 10 slots after the buy filled. Fresh-curve momentum that
  has not arrived in 10 slots usually is not coming, and freeing the
  position slot lets the bot take the next launch, which also helps reach
  the 20-mint guardrail.
- Immediate exit if the creator sells.

## Bookkeeping

Fills drive the state machine: a filled buy starts the hold clock at its
fill slot (orders fill 2 slots after the decision), a filled sell retires
the trade, a rejected or failed buy frees the position slot, and a failed
sell re-arms the exit for the next batch. Each mint is attempted at most
once. Watched coins that age past the entry window without a trade are
pruned so memory stays flat over the replay.

## Honesty notes

This is a heuristic, not a proven edge. Fresh pump.fun curves are mostly
noise and many die within slots; the tight stops and small stake are there
to bound the damage, and the entry filters only remove the most obviously
bad setups (creator-loaded, already crowded, no real liquidity). No
performance claim is made here; the dev-window grade is the only evidence,
and the final window is different data.

## Validation

grade-local (process driver): 536 fills over 268 coins, 268 round trips, win rate 14.6%, max drawdown 0.043 SOL, guardrails met. Net PnL negative on the dev replay, below hold-cash; reported honestly, no tuning claims.
