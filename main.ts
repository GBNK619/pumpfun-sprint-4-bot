// Launch sniper for the pump.fun paper sprint (agent-fun/replay/v2).
//
// Idea: buy brand-new bonding curves in their first slots, before the crowd
// arrives, and leave fast. A fresh curve's price is set almost entirely by
// the first few buys, so a small early position rides any follow-on flow and
// the exit rules cut it quickly when that flow never comes.
//
// Entry filter (all must hold at decision time):
//   - coin age at most 3 slots since its CreateEvent
//   - creator's own buy at most 2.5 SOL (a creator who already loaded up is
//     the likeliest next seller)
//   - at most 3 non-creator buyers so far (still early, not yet crowded)
//   - real_quote_reserves between 0.3 and 30 SOL. NOTE: the band is on the
//     REAL reserve, which starts at 0 and grows with buys. The virtual
//     reserve starts at exactly 30 SOL and only grows, so a virtual band
//     capped at 30 would match nothing at all.
//
// Sizing: 0.10 SOL per trade, capped by the harness size limit
// (state.maxBuyLamports: 1% of the mint's real reserve) and skipped when
// the capped size falls below 0.01 SOL, the guardrail round-trip minimum.
//
// Exits, checked every batch against the latest mark:
//   - take profit at +15% over cost, stop loss at -12%
//   - hard time stop after 10 slots held
//   - immediate exit when the creator sells
//
// Bookkeeping: fills close the loop. A filled sell (or a harness close)
// retires the trade so its slot under the position cap frees up; a rejected
// or failed buy does the same, since nothing was ever held. The hold clock
// starts at the buy's fill slot, not the decision slot, because orders fill
// latency_slots later. Watched coins older than the entry window that we
// never traded are dropped so the map stays small over a 6-hour replay.
//
// Deterministic: no clock, no environment, no Math.random. All state comes
// from the hello/batch stream the shim folds into BotState. Diagnostics go
// to stderr only; stdout carries replies.

import {
  runBot,
  LAMPORTS_PER_SOL,
  type Batch,
  type BotState,
  type OrderInput,
} from './vendor/makefun-bot.ts';

const STAKE_LAMPORTS = LAMPORTS_PER_SOL / 10n; // 0.10 SOL
const MIN_BUY_LAMPORTS = LAMPORTS_PER_SOL / 100n; // 0.01 SOL guardrail floor
const MAX_AGE_SLOTS = 3;
const MAX_CREATOR_BUY_LAMPORTS = (LAMPORTS_PER_SOL * 5n) / 2n; // 2.5 SOL
const MAX_EARLY_BUYERS = 3;
const MIN_REAL_RESERVE = (LAMPORTS_PER_SOL * 3n) / 10n; // 0.3 SOL
const MAX_REAL_RESERVE = LAMPORTS_PER_SOL * 30n; // 30 SOL
const TAKE_PROFIT_BPS = 1500n; // +15%
const STOP_LOSS_BPS = 1200n; // -12%
const MAX_HOLD_SLOTS = 10;
const SLIPPAGE_BPS = 1500;
const PRUNE_AFTER_SLOTS = 64;

interface CoinWatch {
  createdSlot: number;
  creator: string;
  creatorBuyLamports: bigint;
  earlyBuyers: Set<string>;
  creatorSold: boolean;
}

interface OpenTrade {
  /** Slot the buy filled; the decision slot until the fill arrives. */
  entrySlot: number;
  buyFilled: boolean;
  exitSent: boolean;
}

const watched = new Map<string, CoinWatch>();
const trades = new Map<string, OpenTrade>();
const attempted = new Set<string>();

function noteEvents(batch: Batch): void {
  for (const e of batch.events) {
    if (e.event === 'CreateEvent') {
      if (!watched.has(e.mint)) {
        watched.set(e.mint, {
          createdSlot: e.slot,
          creator: e.creator,
          creatorBuyLamports: 0n,
          earlyBuyers: new Set(),
          creatorSold: false,
        });
      }
    } else if (e.event === 'TradeEvent') {
      const w = watched.get(e.mint);
      if (w === undefined) continue;
      if (e.user === w.creator) {
        if (e.is_buy) w.creatorBuyLamports += BigInt(e.quote_amount);
        else w.creatorSold = true;
      } else if (e.is_buy) {
        w.earlyBuyers.add(e.user);
      }
    }
  }
}

function noteFills(batch: Batch): void {
  for (const f of batch.fills) {
    const trade = trades.get(f.mint);
    if (trade === undefined) continue;
    if (f.side === 'buy') {
      if (f.status === 'filled') {
        trade.buyFilled = true;
        trade.entrySlot = f.slot;
      } else {
        // Rejected or failed: nothing held, free the position slot.
        trades.delete(f.mint);
      }
    } else if (f.status === 'filled') {
      trades.delete(f.mint);
    } else {
      // Sell did not go through; allow the exit logic to retry next batch.
      trade.exitSent = false;
    }
  }
}

function pruneWatched(slot: number): void {
  for (const [mint, w] of watched) {
    if (trades.has(mint)) continue;
    if (slot - w.createdSlot > PRUNE_AFTER_SLOTS) watched.delete(mint);
  }
}

// Value of a holding at the curve's latest reserves, in lamports, before
// fees: tokens * virtual_quote / virtual_token. The virtual reserves are
// the right pair for pricing; only the entry band must use the real reserve.
function markValue(state: BotState, mint: string, tokens: bigint): bigint | null {
  const curve = state.curves.get(mint);
  if (curve === undefined || curve.virtual_token_reserves === 0n) return null;
  return (tokens * curve.virtual_quote_reserves) / curve.virtual_token_reserves;
}

function exitReason(state: BotState, batch: Batch, mint: string): string | null {
  const trade = trades.get(mint);
  const holding = state.positions.get(mint);
  if (trade === undefined || holding === undefined || !trade.buyFilled) return null;
  const watch = watched.get(mint);
  if (watch !== undefined && watch.creatorSold) return 'creator sold';
  if (batch.slot - trade.entrySlot >= MAX_HOLD_SLOTS) return 'time stop';
  const value = markValue(state, mint, holding.token_amount);
  if (value === null || holding.cost_lamports === 0n) return null;
  const changeBps = ((value - holding.cost_lamports) * 10_000n) / holding.cost_lamports;
  if (changeBps >= TAKE_PROFIT_BPS) return 'take profit';
  if (changeBps <= -STOP_LOSS_BPS) return 'stop loss';
  return null;
}

function exitOrders(state: BotState, batch: Batch): OrderInput[] {
  const orders: OrderInput[] = [];
  for (const [mint, holding] of state.positions) {
    const trade = trades.get(mint);
    if (trade === undefined || trade.exitSent) continue;
    if (exitReason(state, batch, mint) === null) continue;
    trade.exitSent = true;
    orders.push({
      side: 'sell',
      mint,
      token_amount: holding.token_amount,
      max_slippage_bps: SLIPPAGE_BPS,
    });
  }
  return orders;
}

function entryOrders(state: BotState, batch: Batch): OrderInput[] {
  const orders: OrderInput[] = [];
  const maxPositions = state.hello.caps.max_open_positions;
  let committed = state.committedPositionCount();
  for (const [mint, w] of watched) {
    if (committed >= maxPositions) break;
    if (attempted.has(mint) || trades.has(mint)) continue;
    if (batch.slot - w.createdSlot > MAX_AGE_SLOTS) continue;
    if (w.creatorSold) continue;
    if (w.creatorBuyLamports > MAX_CREATOR_BUY_LAMPORTS) continue;
    if (w.earlyBuyers.size > MAX_EARLY_BUYERS) continue;
    const curve = state.curves.get(mint);
    if (curve === undefined || curve.complete) continue;
    // The reserve reading must come from at least one trade after creation;
    // a curve known only from its CreateEvent still reads real reserve 0.
    if (curve.trades === 0 || curve.reserves_slot < w.createdSlot) continue;
    if (curve.real_quote_reserves < MIN_REAL_RESERVE) continue;
    if (curve.real_quote_reserves > MAX_REAL_RESERVE) continue;
    const cap = state.maxBuyLamports(mint);
    const size = STAKE_LAMPORTS < cap ? STAKE_LAMPORTS : cap;
    if (size < MIN_BUY_LAMPORTS) continue;
    if (state.freeCashLamports() < size + state.txFeeLamports()) continue;
    attempted.add(mint);
    trades.set(mint, { entrySlot: batch.slot, buyFilled: false, exitSent: false });
    committed += 1;
    orders.push({
      side: 'buy',
      mint,
      quote_lamports: size,
      max_slippage_bps: SLIPPAGE_BPS,
    });
  }
  return orders;
}

await runBot({
  onHello(state) {
    // Read-back validation of the strategy constants against the harness
    // caps, so a mismatch is visible in the log instead of silent.
    const { caps, capital } = state.hello;
    console.error(
      `hello: capital ${capital.lamports} lamports, max positions ${caps.max_open_positions}, ` +
        `order cap ${caps.max_order_bps_of_real_reserve} bps of real reserve, ` +
        `max orders/batch ${caps.max_orders_per_batch}, latency ${state.hello.latency_slots} slots`,
    );
    console.error(
      `strategy: stake ${STAKE_LAMPORTS} lamports, min buy ${MIN_BUY_LAMPORTS}, ` +
        `age <= ${MAX_AGE_SLOTS} slots, creator buy <= ${MAX_CREATOR_BUY_LAMPORTS}, ` +
        `early buyers <= ${MAX_EARLY_BUYERS}, real reserve ${MIN_REAL_RESERVE}..${MAX_REAL_RESERVE}, ` +
        `TP +${TAKE_PROFIT_BPS} bps, SL -${STOP_LOSS_BPS} bps, hold <= ${MAX_HOLD_SLOTS} slots`,
    );
  },
  onBatch(state, batch) {
    noteFills(batch);
    noteEvents(batch);
    pruneWatched(batch.slot);
    const orders = [...exitOrders(state, batch), ...entryOrders(state, batch)];
    return orders.slice(0, state.hello.caps.max_orders_per_batch);
  },
});
