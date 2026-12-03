# Varry (VarPerp) — Locked Specification

## Overview
A bet on how wild the price gets, not which way it goes. Long Wild wins if realized movement over a fixed epoch is bigger than the strike. Short Wild wins if it is calmer. The program measures movement itself from price samples, so nobody decides the result.

## Locked Design

- **Feed:** Pyth sponsored SOL/USD `PriceUpdateV2` account on devnet `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, owned by the receiver program `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`. Read over RPC only. Do not use the Hermes API.
- **Sampling:** Anyone can post a sample (permissionless). The program accepts a sample only if:
  1. (a) the feed account has the expected owner,
  2. (b) its `publish_time` is strictly greater than the last accepted sample's `publish_time`,
  3. (c) its age is at most 45 seconds at the time of posting,
  4. (d) it lands inside the epoch window.
  Anything else is rejected.
- **Returns:** For consecutive accepted samples,
  `r_k = trunc(((P_k - P_{k-1}) * 1,000,000) / P_{k-1})`, signed integer in ppm (`1e-6`), using raw integer prices with the same exponent.
- **Realized variance:** `RV = (sum of r_k squared) / N`, where `N` is the number of returns. Use `u128` or `i128` fixed point. No logarithms.
- **Void rule:** If `N` is below `N_min` at epoch end, the market is void and everyone is refunded.
- **Strike `K` and cap `C`:** Set at market creation. `C = 4 * K`.
- **Payoff per unit of size `S`:** Long receives `S * clamp((RV - K) / K, -1, 3)`. The short side is the exact opposite (zero-sum).
- **Collateral, posted up front:** Long posts `S` (max loss), short posts `3S` (max loss).
- **Counterparty:** A seeded demo vault takes the other side of every position, labeled `"Seeded Demo Counterparty"`. The program enforces that the vault's free balance covers the worst case of all open positions, and caps position size so the vault cannot become insolvent.
- **Settlement:** Permissionless after the epoch ends. Withdrawals only after settlement.
- **Two modes, both labeled on screen:**
  - **REAL mode:** Pyth feed, 10 minute epochs, about 30 second sampling, `N_min = 12`. Back-to-back epochs always running.
  - **FAST DEMO mode:** A labeled demo feed account that our own script writes to every 5 seconds, 90 second epoch, `N_min = 12`. Math and rules are real, only the price source is MOCKED. Each market stores its feed account and expected owner, so one program serves both modes.
- **Choosing `K`:** Compute it from the real probe series so demos are not flat. Set `K` to the median of the squared 30 second returns observed in the probe, in ppm squared.

## Out of Scope (Phase 0)
Other assets, real money, a perp engine, liquidations, AI features, tokens, mainnet, any UI in this phase.
