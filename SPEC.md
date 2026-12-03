# Varry (VarPerp) — Locked Specification (SPEC v1.1)

## Overview
A bet on how wild the price gets, not which way it goes. Long Wild wins if realized movement over a fixed epoch is bigger than the strike. Short Wild wins if it is calmer. The program measures movement itself from price samples, so nobody decides the result.

## Locked Design (v1.1)

1. **Strike `K` and cap `C`:** Strike `K` is the MEAN of squared returns (not the median). From the probe: `K = 956,243 ppm^2`, `C = 4K = 3,824,972 ppm^2`.
2. **Returns:** `r_k = trunc(((P_k - P_{k-1}) * 1,000,000) / P_{k-1})` in ppm, then clamp to `+/- 1,000,000 ppm` to bound the math. `N = accepted samples minus 1`. The first accepted sample is only the baseline.
3. **Realized variance:** `RV = (sum of r_k^2) / N`, in `i128`/`u128`. No logarithms.
4. **Payoff (multiply before dividing):** `pnl_long = trunc(S * (clamp(RV, 0, 4K) - K) / K)`, range `-S` to `+3S`. `Long payout = S + pnl_long`. `Short payout = 3S - pnl_long`. Zero-sum.
5. **Collateral:** Native devnet SOL in lamports. Long posts `S`. Short posts `3S`. No SPL tokens.
6. **Window rule:** A sample is accepted only if its `publish_time` is in `[epoch_start, epoch_end)`, half-open.
7. **Age rule:** `age = Clock unix time minus publish_time`. Reject if `age > 45s`. Reject if `age < -10s`. Accept small negative skew down to `-10s`.
8. **Monotonicity:** `publish_time` must be strictly greater than the last accepted `publish_time`.
9. **`MAX_GAP`:** If the gap between consecutive accepted `publish_times` exceeds `45s`, mark the epoch `VOID` (refund everyone). This stops anyone gaming the result by skipping updates.
10. **Exponent:** Each market stores `expected_exponent`. Reject samples with a different exponent.
11. **Feed checks:** Market stores feed account pubkey and expected owner. Reject wrong owner or wrong account. Parse `PriceUpdateV2` by byte offsets (no extra crates, Playground cannot edit `Cargo.toml`). Require `verification_level == Full`.
12. **Position timing:** Positions open ONLY before `epoch_start`. No joining mid-epoch. No early exit. Hold to settlement.
13. **Vault solvency:** The vault takes the other side of every position. Pool balance (seed plus all user collateral) must cover the worst payout at both extremes, `f = -1` and `f = 3`, where `f = (clamp(RV, 0, 4K) - K) / K`. Payout is linear in `f`, so checking both endpoints is enough. Reject any position that breaks this. Also cap max position size per user (start at `0.1 SOL`).
14. **Settlement & Void:** `N_min = 12` returns. Settlement is permissionless after `epoch_end`. Withdrawals only after settlement. Void means full refund.
15. **Two modes, both labeled on screen:**
    - **REAL mode:** Pyth sponsored SOL/USD `PriceUpdateV2` account on devnet (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`), owned by `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, 10 minute epochs, ~30s sampling, `N_min = 12`.
    - **FAST DEMO mode:** A labeled demo feed account owned by our own program (`write_demo_feed` writes a 134-byte `PriceUpdateV2`-style layout), 90 second epoch, 5s sampling, `N_min = 12`. Math and rules are real; only the price source is MOCKED.

## SPEC v1.2 Amendments
15. Per-market params `max_age_sec` and `max_gap_sec` replace the global 45s constants. REAL markets: `45` and `45`. FAST DEMO markets: `12` and `12`. MIN age stays `-10`.
16. `settle` only allowed when `now >= epoch_end + max_age_sec` (grace so every in-window sample can still be posted).
17. Coverage rule, checked in `settle`: store `first_publish_time` on the first accepted sample. The market is `VOID` (full refund) if `sample_count == 0`, or `first_publish_time > epoch_start + max_gap_sec`, or `last_publish_time < epoch_end - max_gap_sec`.
18. Rounding dust: track `position_count` on the market. In `settle`, when the market is not void, the vault transfers an extra `position_count` lamports into the market account, in addition to any shortfall. Vault solvency math must include that extra amount (add `position_count` lamports to the vault reserve calculation per position).

## Out of Scope (Phase 1)
The web app, the drip service, any UI, other assets, mainnet.
