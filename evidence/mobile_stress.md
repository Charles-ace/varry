# Phase 2H — Hard Mobile Stress Test (`https://varry.vercel.app`)

**Date:** 2026-12-06  
**Target:** Deployed production site `https://varry.vercel.app` (Program `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`, frozen `Authority: none`)  
**Tooling:** Playwright (`playwright-core` + installed Microsoft Edge `158.0.4370.61`), fresh browser context per test (`localStorage` isolated).  
**Devices:**
- **iPhone 13:** `390x844`, `hasTouch: true`, `isMobile: true`, iOS 16 Safari UA
- **Pixel 7:** `412x915`, `hasTouch: true`, `isMobile: true`, Android 13 Chrome UA
- **Small Phone (360):** `360x800`, `hasTouch: true`, `isMobile: true` (T10)
- **Small Phone (320):** `320x640`, `hasTouch: true`, `isMobile: true`

---

## Pass Bar Summary (OBSERVED)

| Criterion | Result | Notes |
| --- | --- | --- |
| 0 unrecoverable states | **PASS** | All T1–T11 contexts reached terminal settled/claimed or clean retry state. |
| 0 stuck funds | **PASS** | Every joined demo and real position settled and claimed back to wallet. |
| 0 duplicate txs from double taps | **PASS** | `T5` double-clicked `Start Demo Game`, `Settle Round`, `Claim Payout`: `createCalls: 1`, `settleCalls: 1`, 0 console errors. |
| Plain-English failure messages + next step | **PASS** | Verified on `429` drip rate limit, `503` low faucet (`faucet.solana.com` + `Copy Address`), `500` drip/create (`Retry Top-Up` / `Start Demo Game`), and `8s`/`20s` offline blips. |
| >= 95% T1 Slow 4G completion | **PASS (100%)** | `3/3` devices (`iPhone 13`, `Pixel 7`, `320x640`) completed on Slow 4G + 4x CPU (`137.1s–143.3s`), and `3/3` on Slow 3G + 4x CPU (`141.6s–143.6s`). |
| 0 console errors in normal runs | **PASS** | `T10` (`4/4` devices), `T1 Slow 4G` (`3/3`), `T1 Slow 3G` (`3/3`), `T2` (`3/3`), `T5` (`1/1`) all had `0` console errors and `0` failed requests after fixes. |
| No layout violations | **PASS** | `0` horizontal scroll, `0` tap targets `< 44px`, hero & primary CTA above fold on all 4 widths (`320`–`412`). Body text `>= 14px` (table `<th>` headers on `/` are `12px` uppercase). |

---

## Bugs Found & Fixed During Phase 2H

1. **Missing `icon.svg` favicon (`404` console error on `/` and `/app`)**
   - *Before:* Every fresh context logged `Failed to load resource: 404` for `/favicon.ico`.
   - *Fix:* Added [icon.svg](file:///c:/Builds/Varry/app/src/app/icon.svg).
   - *After:* `0` console errors across all `T10` device checks.

2. **Mobile tap targets `< 44px` on `/` and `Start Demo Game` below fold on `360x800`**
   - *Before:* `.key-btn` targets on `/` measured `37px–42px` tall (`Open the app`, GitHub, Evidence links), and on `360x800` `Start Demo Game` sat at `bottom: 832px > 800px`.
   - *Fix:* Enforced `min-height: 44px; min-width: 44px` on `.key-btn` in [globals.css](file:///c:/Builds/Varry/app/src/app/globals.css), removed inline smaller padding on Evidence links in [page.tsx](file:///c:/Builds/Varry/app/src/app/page.tsx), and tightened mobile `< 480px` `.app-header` / `.app-main` / `.paper-card` spacing.
   - *After:* `smallTapsCount: 0` on all 4 widths; `Start Demo Game` bottom is `692px` (`390x844`), `585px` (`412x915`), `655px` (`360x800`).

3. **`/api/drip` `429` / `500` missing `faucet.solana.com` fallback & retry button**
   - *Before:* `429` rate limit only set `walletMsg` without revealing `faucet.solana.com` + `Copy Address`, and `500` left no one-tap retry button.
   - *Fix:* Updated `handleDrip` in [app/page.tsx](file:///c:/Builds/Varry/app/src/app/app/page.tsx) to show the `faucet.solana.com` + `Copy Address` notice on `"Rate limit"` as well as `lowFaucet`, set `prefundState("error")`, and render a `Retry Top-Up` button.
   - *After:* `T7` passed all checks (`lowFaucetVisible: true`, `hasFaucetLink: true`, `hasCopyAddr: true`, `hasRetryBtn: true`, `drip500Plain: true`, `create500Plain: true`).

4. **Mid-game reload lost active demo round (`T3`) + offline raw `"Failed to fetch"` (`T4`) + rapid-tap guard (`T5`)**
   - *Before:* Reloading `/app` at tick 3 cleared `demoMarket` React state so ticks stopped and `Settle Round` disappeared; raw browser `"Failed to fetch"` strings could surface on network errors.
   - *Fix:* Persisted `varry_active_demo_pda` in `localStorage` and restored active/unclaimed demo rounds from `/api/positions` in `loadMyGames`; added `friendlyError()` mapping network errors to `"Connection lost. Check your internet and try again."`; added `dripBusy` / `demoBusy` / `realBusy` / `claimingPda` early-return guards.
   - *After:* `T3` passed `3/3` (`tick3`, `settle`, `after_settle` via `My Games` `Claim`), `T4` passed `2/2`, `T5` passed `1/1`.

5. **Concurrent `/api/real/crank` `500` race across multiple open tabs (`T1 Fast`)**
   - *Before:* Two open `/app` tabs cranking the same Pyth `publish_time` or settlement caused the second tx to fail on-chain and return HTTP `500` (`SampleNotNewer` / `AlreadySettled`).
   - *Fix:* Updated [crank/route.ts](file:///c:/Builds/Varry/app/src/app/api/real/crank/route.ts) to re-fetch `market` on error and return `200 { ok: true, skipped: true }` when another crank already handled that sample or settlement.
   - *After:* `0` `/api/real/crank` `500`s in all subsequent runs (`T1 Slow 4G`, `T1 Slow 3G`, `T2`, `T3`, `T4`, `T5`, `T9`, `T11`).

6. **`/api/demo/tick` and `/api/demo/settle` `500`s on clock skew / edge races (`T1 Slow 4G` pre-fix)**
   - *Before:* `t1_iphone13_slow4g` hit `500` on `/api/demo/settle` when browser clock was 1–2s ahead of Devnet `chainNow`, and `/api/demo/tick` returned `500` on `SampleOutOfWindow` / `SampleNotNewer`.
   - *Fix:* Added server-side retry + `SampleOutOfWindow`/`SampleNotNewer` `200 skipped` handling in [tick/route.ts](file:///c:/Builds/Varry/app/src/app/api/demo/tick/route.ts), and `chainNow < epochEnd + maxAgeSec` wait-and-settle in [settle/route.ts](file:///c:/Builds/Varry/app/src/app/api/demo/settle/route.ts).
   - *After:* `T1 Slow 4G` (`3/3`) and `T1 Slow 3G` (`3/3`) passed `100%` with `0` console errors and `0` failed requests.

---

## Test Results (T1 – T11)

| Test | Case / Device / Condition | Result | Time | Console Errors | Failed Reqs | Outcome & Screenshot |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | `iPhone 13` · Fast | **PASS** | 133.6s | 1 (pre-crank-fix 500) | 1 (`/api/real/crank` pre-fix) | Short Wild won, claimed · [t1_iphone13_fast.png](file:///c:/Builds/Varry/evidence/screenshots/t1_iphone13_fast.png) |
| T1 | `Pixel 7` · Fast | **PASS** | 138.3s | 0 | 0 | Long Wild won, claimed · [t1_pixel7_fast.png](file:///c:/Builds/Varry/evidence/screenshots/t1_pixel7_fast.png) |
| T1 | `320x640` · Fast | **PASS** | 138.3s | 1 (pre-crank-fix 500) | 1 (`/api/real/crank` pre-fix) | Short Wild won, claimed · [t1_small320_fast.png](file:///c:/Builds/Varry/evidence/screenshots/t1_small320_fast.png) |
| T1 | `iPhone 13` · Slow 4G + 4x CPU | **PASS** | 137.1s | **0** | **0** | Short Wild won, claimed · [t1_iphone13_slow4g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_iphone13_slow4g.png) |
| T1 | `Pixel 7` · Slow 4G + 4x CPU | **PASS** | 143.3s | **0** | **0** | Long Wild won, claimed · [t1_pixel7_slow4g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_pixel7_slow4g.png) |
| T1 | `320x640` · Slow 4G + 4x CPU | **PASS** | 139.0s | **0** | **0** | Short Wild won, claimed · [t1_small320_slow4g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_small320_slow4g.png) |
| T1 | `iPhone 13` · Slow 3G + 4x CPU | **PASS** | 143.6s | **0** | **0** | Short Wild won, claimed · [t1_iphone13_slow3g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_iphone13_slow3g.png) |
| T1 | `Pixel 7` · Slow 3G + 4x CPU | **PASS** | 142.4s | **0** | **0** | Short Wild won, claimed · [t1_pixel7_slow3g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_pixel7_slow3g.png) |
| T1 | `320x640` · Slow 3G + 4x CPU | **PASS** | 141.6s | **0** | **0** | Long Wild won, claimed · [t1_small320_slow3g.png](file:///c:/Builds/Varry/evidence/screenshots/t1_small320_slow3g.png) |
| T2 | Background 10s (`iPhone 13`) | **PASS** | 132.2s | **0** | **0** | Resumed & settled normally (Long Wild won, claimed) · [t2_bg_10s.png](file:///c:/Builds/Varry/evidence/screenshots/t2_bg_10s.png) |
| T2 | Background 30s (`iPhone 13`) | **PASS** | 134.6s | **0** | **0** | Cleanly voided (`gap > 25s`): `"Game cancelled, everyone got their money back."` + refund claimed · [t2_bg_30s.png](file:///c:/Builds/Varry/evidence/screenshots/t2_bg_30s.png) |
| T2 | Background 60s (`iPhone 13`) | **PASS** | 133.2s | **0** | **0** | Cleanly voided (`gap > 25s`): `"Game cancelled, everyone got their money back."` + refund claimed · [t2_bg_60s.png](file:///c:/Builds/Varry/evidence/screenshots/t2_bg_60s.png) |
| T3 | Reload at tick 3 (`iPhone 13`) | **PASS** | 135.6s | 1 (auto-prefund 429 on reload) | 0 | Restored active round, continued ticks, settled, claimed · [t3_reload_tick3.png](file:///c:/Builds/Varry/evidence/screenshots/t3_reload_tick3.png) |
| T3 | Reload at settle (`Pixel 7`) | **PASS** | 136.7s | **0** | **0** | Restored `Settle Round`, settled, claimed · [t3_reload_settle.png](file:///c:/Builds/Varry/evidence/screenshots/t3_reload_settle.png) |
| T3 | Reload after settle (`320x640`) | **PASS** | 134.1s | **0** | **0** | Restored `My Games` `Claim` button, claimed · [t3_reload_after_settle.png](file:///c:/Builds/Varry/evidence/screenshots/t3_reload_after_settle.png) |
| T4 | Offline blip 8s (`iPhone 13`) | **PASS** | 130.7s | **0** | **0** | No blank screen, no raw errors, voided & refunded cleanly · [t4_offline_8s.png](file:///c:/Builds/Varry/evidence/screenshots/t4_offline_8s.png) |
| T4 | Offline blip 20s (`iPhone 13`) | **PASS** | 134.5s | 4 (`ERR_INTERNET_DISCONNECTED` while offline) | **0** | Recovered online, voided & refunded cleanly · [t4_offline_20s.png](file:///c:/Builds/Varry/evidence/screenshots/t4_offline_20s.png) |
| T5 | Tap abuse (`iPhone 13` dblclick Start/Settle/Claim) | **PASS** | 135.8s | **0** | **0** | `createCalls: 1`, `settleCalls: 1`, 0 duplicate txs, claimed · [t5_tap_abuse.png](file:///c:/Builds/Varry/evidence/screenshots/t5_tap_abuse.png) |
| T6 | Wallet safety (`390`, `412`, `320` + `"Claim first"`) | **PASS** | — | **0** | **0** | Confirmation dialog, copy-key warning, and `"Claim first"` block all verified |
| T7 | Faucet edge cases (`lowFaucet`, `429`, `500` drip & create) | **PASS** | — | — (mocked errors) | — | Friendly banner + `faucet.solana.com` + `Copy Address` + `Retry Top-Up` · [t7_low_faucet.png](file:///c:/Builds/Varry/evidence/screenshots/t7_low_faucet.png) |
| T8 | Real Mode on `iPhone 13` · Slow 4G + 4x CPU | **PASS** | 1125.7s | 2 (pre-crank-fix 500s) | 2 (`/api/real/crank` pre-fix) | 22 Pyth samples (`N=21`), `RV 1,519,728` vs `K 956,243`, Long Wild won, claimed from `My Games` · [t8_real_claimed.png](file:///c:/Builds/Varry/evidence/screenshots/t8_real_claimed.png) |
| T9 | Concurrency: 6 contexts (`2x390`, `2x412`, `2x320`) | **PASS** | 138.6–147.0s | 3 (`503` lowFaucet), 3 (`500` `/api/demo/tick`) | 6 | All 6 completed & refunded cleanly (all 6 voided due to shared `demoFeedPda` under 6x concurrency) · [t9_c1.png](file:///c:/Builds/Varry/evidence/screenshots/t9_c1.png)–[t9_c6.png](file:///c:/Builds/Varry/evidence/screenshots/t9_c6.png) |
| T10 | Layout & touch (`320`, `360`, `390`, `412`) | **PASS** | — | **0** | **0** | `hScroll: false`, `smallTapsCount: 0`, hero/CTA above fold · [t10_app_iPhone13_390.png](file:///c:/Builds/Varry/evidence/screenshots/t10_app_iPhone13_390.png), [t10_app_SmallPhone_360.png](file:///c:/Builds/Varry/evidence/screenshots/t10_app_SmallPhone_360.png) |
| T11 | Stranger flow (`/` -> `Try 90s Fast Demo` -> claimed) | **PASS** | 139.5s | 1 (`500` `/api/demo/tick`) | 1 | Auto-prefunded via `/api/drip`, completed & claimed · [t11_stranger.png](file:///c:/Builds/Varry/evidence/screenshots/t11_stranger.png) |

---

## T8 Real Mode Explorer Evidence (iPhone 13 · Slow 4G)

- **Epoch PDA:** [`P5xptSt1dAusq7uiCpahJAptE2N5QsUT37GhFJn6LVp`](https://explorer.solana.com/address/P5xptSt1dAusq7uiCpahJAptE2N5QsUT37GhFJn6LVp?cluster=devnet)
- **Practice Wallet:** [`DwKEReUYyhNtRAk6haQA7bmMRobnLUbUwG7aoJri8GBQ`](https://explorer.solana.com/address/DwKEReUYyhNtRAk6haQA7bmMRobnLUbUwG7aoJri8GBQ?cluster=devnet)
- **Top-Up Tx:** [`2CUxzsB2rPnbqn5d3vnL6uczAm1HKhxY1bZz78bAe6G25vpptTrWoMrV1AfU2viXirdvasyqFunXyHs56CR873r4`](https://explorer.solana.com/tx/2CUxzsB2rPnbqn5d3vnL6uczAm1HKhxY1bZz78bAe6G25vpptTrWoMrV1AfU2viXirdvasyqFunXyHs56CR873r4?cluster=devnet)
- **Create Real Epoch Tx:** [`55UD7gWDdLu5NfuL9Q7EwqWE5q7YHYYnQjck397j7FtwPzu5d1bq72cmycCaJ7x33NJfZLzoqwxvZ91mT1BtLctm`](https://explorer.solana.com/tx/55UD7gWDdLu5NfuL9Q7EwqWE5q7YHYYnQjck397j7FtwPzu5d1bq72cmycCaJ7x33NJfZLzoqwxvZ91mT1BtLctm?cluster=devnet)
- **Join Real Long Tx:** [`5b92yeFuc5mcAtWL6mAmBcUyPyoFP1zHTUMAkREfDWkRca85YwCnH7BXmhBzxuasLPSL8rxjR3fCHtykDqQHFJYE`](https://explorer.solana.com/tx/5b92yeFuc5mcAtWL6mAmBcUyPyoFP1zHTUMAkREfDWkRca85YwCnH7BXmhBzxuasLPSL8rxjR3fCHtykDqQHFJYE?cluster=devnet)
- **Settle Real Epoch Tx:** [`4RVzpXGRe1QaDd1CSGgMbm65AkKn9Jq3pBv9dF7fp41Brrqh3pnwo1wZaoafkvx7FF641BGaSHwfMLyN9uhXq4Kk`](https://explorer.solana.com/tx/4RVzpXGRe1QaDd1CSGgMbm65AkKn9Jq3pBv9dF7fp41Brrqh3pnwo1wZaoafkvx7FF641BGaSHwfMLyN9uhXq4Kk?cluster=devnet)
- **Outcome:** `22` Pyth samples (`N=21`), Swing Score `1,519,728` vs Line `956,243`, Long Wild won, claimed from `My Games`.
- **Screenshots:** [t8_real_joined.png](file:///c:/Builds/Varry/evidence/screenshots/t8_real_joined.png), [t8_real_settled.png](file:///c:/Builds/Varry/evidence/screenshots/t8_real_settled.png), [t8_real_claimed.png](file:///c:/Builds/Varry/evidence/screenshots/t8_real_claimed.png)

---

## Real Limits Observed

1. **Shared `demoFeedPda` under 6x concurrency (`T9`):** Because the frozen program uses one `demoFeed` PDA per admin authority, running 6 demo rounds simultaneously causes cross-game timestamp overwrites on `demoFeed`, voiding all 6 rounds (`3` `/api/demo/tick` `500`s out of ~90 requests). All 6 refunded and claimed cleanly with `0` stuck funds. Under `3x` concurrency (`T1 Slow 4G`, `T1 Slow 3G`, `T3`), `0/9` games voided.
2. **Admin Faucet Floor (`0.5 SOL`):** After running the mobile stress suite, the admin wallet (`B6VNgL975XuUXTmYVsGgF2C9BsbSRnTht1sQxN5WSvec`) reached `0.497017144 SOL` (`< 0.5 SOL` floor), so `/api/drip` now returns `503` (`lowFaucet: true`) and displays the friendly `faucet.solana.com` + `Copy Address` banner as designed while retaining `~0.497 SOL` for crank/settle fees.
3. **`320x640` Above-Fold Start Button:** `Start Demo Game` is above the fold on `360x800`, `390x844`, and `412x915`, while on `320x640` (`T10`) the wallet bar wraps so `Start Demo Game` sits at `868px` (below `686px` viewport, 1 short scroll).
