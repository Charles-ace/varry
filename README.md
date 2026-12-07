# Varry (VarPerp)

Varry is a Solana Devnet volatility market where you bet on **how wild SOL's price gets, not which way it goes**. **Long Wild** wins if SOL swings more than the strike line over a fixed epoch; **Short Wild** wins if it stays calmer. An on-chain Anchor program (`C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`) measures realized variance directly from price samples, enforces bounded zero-sum payoffs (`-1×` to `+3×` collateralized upfront), and automatically voids and refunds everyone if feed coverage breaks.

- **Live App:** https://varry.vercel.app (Landing `/` · Console `/app` · Evidence `/evidence`)
- **Program ID (Devnet):** `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`
- **ProgramData:** `8kkDwov9UtQrwjBfo246k9NuvyTBQQxubnvYSbXf2Bv9` · **Deployed SHA-256:** `835397dd5cdd82f9f0e84fecd101179ce3fefd3f58badbf69e39c4bde462aae3`
- **Upgrade authority:** `none (frozen)` ([Freeze Tx](https://explorer.solana.com/tx/3SrFWdt95kfyR3KpT1iM5mhwu2Gbu99GEuDJtLYa6M5htwmVc4DpeQMtBSQJtQg9enHGczP4v1CZmtE4fqeT39yc?cluster=devnet))

---

## Judge Path (About 2 Minutes, Mostly the 90-Second Game)

1. Open **https://varry.vercel.app/app** — a throwaway Devnet practice wallet is automatically created and pre-funded in the background with **`0.0325 SOL`** (enough for either **Long Wild** `1x` or **Short Wild** `3x` collateral at the `0.01 SOL` default; `New Wallet` resets it anytime).
2. Keep the default **Long Wild** and **0.01 SOL** size (`0.05 SOL` max UI cap).
3. Click **Start Demo Game** in the **90-Second Fast Demo** card and wait for the join tx (`~3–4s` to land inside the 20s lead window).
4. Watch live ticks plot on the SVG chart as the **Swing Score** updates against the calibrated demo line (`1,471,782`).
5. After the 90-second window + 12-second grace period, click **Settle Round**, then **Claim Payout**, and inspect every Devnet Explorer link in the **Demo Transaction Log** (or claim later from **My Games**). Measured median duration across the 15-game soak test is **about 2 minutes, mostly the 90-second game** (`135.8s` median).
   *(Optional: check **Skip demo ticks (test void refund)** before starting a demo round to verify automatic VOID & full refund.)*

---

## REAL vs. MOCKED

| Component | Status | Details |
|---|---|---|
| **Network** | **REAL** | Solana Devnet only (no mainnet transactions). |
| **On-chain math & settlement** | **REAL** | Rules and math are identical in both modes, while per-round settings differ: integer ppm returns, realized variance `RV`, cap `C = 4K`, payoff clamping `[-1, 3]`, collateral `S` / `3S`, vault solvency checks, permissionless sampling and settlement. Real Mode voids if fewer than `12` returns (`K = 956,243`, `max_gap` adaptive `31s–45s`); Demo Mode voids if fewer than `6` returns (`K = 1,471,782`, `max_gap = 25s`). |
| **10m Real Mode price feed** | **REAL** | Reads live Pyth sponsored SOL/USD `PriceUpdateV2` account (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`) on Devnet. |
| **90s Fast Demo price feed** | **MOCKED** | Program-owned demo feed account written about every 4.5 seconds by the app server so judges can finish a complete round in ~2 minutes. |
| **Counterparty & SOL** | **MOCKED / PLAY** | Seeded Devnet vault backs every bet; all balances are free Devnet play SOL. |

---

## Trust Notes

- **Admin sets the strike per round:** The admin sets `K` at market creation (`956,243 ppm²` in Real Mode from the Pyth probe mean; `1,471,782 ppm²` in Demo Mode from 500 simulated games).
- **Void on feed stall:** If fewer than `6` returns arrive in Demo (`12` in Real Mode), if any gap exceeds `max_gap_sec` (`45s` Real / `25s` Demo), or if start/end coverage is missed, the market settles as **VOID** and refunds 100% of every player's collateral.
- **Real feed cadence:** In Real Mode, the live Pyth feed updates roughly every ~21 seconds (`min 21s`, `median 21s`, `max 22s` in Run B; [evidence/real_epoch_gaps.md](evidence/real_epoch_gaps.md)). New Real markets adapt `max_gap_sec = clamp(round(1.6 * cadence), 25, 45)` from the most recent settled real market (`31s`–`45s` observed). Because the on-chain program only voids when a single gap exceeds `max_gap_sec`, skipping one update may not void the game when two consecutive gaps together stay under the limit. The program is locked so this is a known limitation.
- **Real Mode tab requirement:** Real Mode needs the `/app` browser tab open for ~12 minutes so `/api/real/crank` can post live Pyth updates; if it closes and misses coverage, the game voids and everyone is refunded.
- **Demo concurrency limit:** All demo rounds share one demo feed account in the frozen program, so the demo is limited to a few simultaneous rounds (max 4 active) and shows a busy message beyond that.
- **Practice money only:** Devnet SOL only — zero real financial value.

---

## Evidence & Verified Runs

- **Phase 0 Pyth Probe:** [evidence/probe_report.md](evidence/probe_report.md) · [evidence/pyth_probe1.jsonl](evidence/pyth_probe1.jsonl) · [evidence/pyth_account_sample.b64](evidence/pyth_account_sample.b64)
- **Phase 1C First Real-Feed Epoch (`real_epoch_1`):** [evidence/real_epoch_1.jsonl](evidence/real_epoch_1.jsonl) (19 samples, `RV = 1,536,400`, Long & Short settled/claimed)
- **Phase 2B Fast Demo Run:** Market [`2D3miXv6U7i4LVdp3a6TBDcMTKTQ2R29N2AboyBUNHn7`](https://explorer.solana.com/address/2D3miXv6U7i4LVdp3a6TBDcMTKTQ2R29N2AboyBUNHn7?cluster=devnet) — 13 samples (`N=12`), `RV = 2,647,534` vs `K = 956,243`, Long Wild won (`0.0122 SOL -> 0.0293 SOL`), [Settle Tx](https://explorer.solana.com/tx/2CWGy3GHCauijC1ZGsmWRLDoPuJQWXL3WkbetSB6jAuVckQJ83fkA39UG9j6sCM2p749bahhQADk1hVHmFfNpMnX?cluster=devnet), [Claim Tx](https://explorer.solana.com/tx/63kMKfJeG6RsDGaaRJceZiesRo6cFKdZmyRu5DPx82L7DHrVjULhvRWjy9Pf4evLkqcZzLxMk9boLzzUQoy992hH?cluster=devnet)
- **Phase 2B Live Real Mode Epoch (`ID 1796516114`):** Market [`97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K`](https://explorer.solana.com/address/97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K?cluster=devnet) — 29 Pyth samples (`N=28`), `RV = 549,113` vs `K = 956,243`, [Settle Tx](https://explorer.solana.com/tx/5Sbkcp2yvg94F8uNZME9BC3noRUMFRCzGULMwtqKhyJiCPpgJGivyKFuLe6McygtjeQeCskhP1GFcPcdayRcKJKH?cluster=devnet)
- **Phase 2B Void Demo Run (`Skip demo ticks`):** Market [`F1iZpSfUGb7SihZVHSZjiZyiAE7RgpHzpfQKEM5Sgbtf`](https://explorer.solana.com/address/F1iZpSfUGb7SihZVHSZjiZyiAE7RgpHzpfQKEM5Sgbtf?cluster=devnet) — 0 samples, [Settle Tx (VOID)](https://explorer.solana.com/tx/2dQKeuGQPAxUCLBda2nEpq3bfFZE3BoPdgqPhfYB3ekVYquNtdecEjvQiEeMq2ByNxYRL2zppKPyiZv1fZJmCfW5?cluster=devnet), [Claim Refund Tx](https://explorer.solana.com/tx/4nhU8CnKQb6JHpeuGsm2pct36uNjqKxGthGb2ByDbG4HWhSnST7zdUrA4amAhzzd9isn7apBm6m32f67zFcybAPH?cluster=devnet)
- **Phase 2C Calibration & Gap Analysis:** [evidence/demo_calibration.md](evidence/demo_calibration.md) (`500` simulated games with `n_min = 6`, `DEMO_STRIKE_K = 1,471,782`, Long Wild `46.0%`) · [evidence/real_epoch_gaps.md](evidence/real_epoch_gaps.md) (Run B cadence `21s–22s`)
- **Phase 2E 15-Game Soak Test:** [evidence/soak_results.md](evidence/soak_results.md) (`15/15` games, `0` voids, median `135.8s`, Long Wild `5/15 = 33.3%`)
- **Phase 2F Capacity & 2x4 Concurrent Soak:** [evidence/concurrent_soak.md](evidence/concurrent_soak.md) (`60/60` burst on Helius Developer `50 RPS` in `1.84s`; `8/8` concurrent games passed with `0` voids, `0` 429s, `100%` reconciled, median `137.2s`; `/api/real/status` `10s` cache + hidden-tab pause cuts idle RPC load to `0 req/min` when hidden)
- **Phase 2C Mobile (`390px`) Demo Run:** Market [`8nGKhs46tPvS7Sa4mLoFasVhNcQz8yuyEqxYTU8md972`](https://explorer.solana.com/address/8nGKhs46tPvS7Sa4mLoFasVhNcQz8yuyEqxYTU8md972?cluster=devnet) — 9 samples (`N=8`), `RV = 1,653,075` vs `K = 1,471,782`, [Settle Tx](https://explorer.solana.com/tx/4t8FEqPMkL2Z6JEdWsYv2EzCuBp91CdzBQXHfxJQwEWKtYT4XuFzvwBxeVVL1QC93gJqd8qfMXBXwkjAALvvgFrf?cluster=devnet), [Claim Tx](https://explorer.solana.com/tx/45wb1ZBnNqjQJixgZX6KSx9i7c8uAzMoFj5za9sV2J8bqsA6zfCo4HWhRnGSSoV3ZhoM1jCnojEg1qCQ2iHGzSDr?cluster=devnet)
- **Phase 2H Hard Mobile Stress Test (T1–T11):** [evidence/mobile_stress.md](evidence/mobile_stress.md) (100% Slow 4G & Slow 3G completion across 390px/412px/320px; T8 Real Mode epoch [`P5xptSt1dAusq7uiCpahJAptE2N5QsUT37GhFJn6LVp`](https://explorer.solana.com/address/P5xptSt1dAusq7uiCpahJAptE2N5QsUT37GhFJn6LVp?cluster=devnet), 22 Pyth samples, [Settle Tx](https://explorer.solana.com/tx/4RVzpXGRe1QaDd1CSGgMbm65AkKn9Jq3pBv9dF7fp41Brrqh3pnwo1wZaoafkvx7FF641BGaSHwfMLyN9uhXq4Kk?cluster=devnet))
- **Phase 2J Final Verification (`n_min = 6`):** `10/10` sequential (`140/140 = 100%` ticks landed, `0` voids) + `4/4` concurrent (`41/41 = 100%` ticks landed) + `4x3` concurrency (`12/12` settled, `0` voids, `9–10` samples/game). Live Long demo ([Market](https://explorer.solana.com/address/5QsNi9c937YpEdV5R7HRaVZTpiGgNh3yiJELxZLJuStx?cluster=devnet), [Claim](https://explorer.solana.com/tx/4hEq6msd1iupUMVhPPYgGVwAgQezaM5ssJm3ta3Vo1HTTX16ug2auRDvXUtATEKMBJMqfMvkWRXsWZCJoum8HoTv?cluster=devnet)) · Live Short demo ([Market](https://explorer.solana.com/address/8GnehPk97WreuD9jJd9D1H9VS64BxxvL674Qc3upxWLg?cluster=devnet), [Claim](https://explorer.solana.com/tx/4QnRmNY7psQrZ3pNjqRHkoGvfvNFsQ3rzH2tU5EDKjAmDpTi2zp1zaN6h6gJVoAM8H4S6vw6bh2aUmjDSWmAcZ2A?cluster=devnet)).
- **Phase 2K Final Code Freeze:** Fresh-wallet Short Wild ([Market](https://explorer.solana.com/address/AGMeA8imSWcj8wxqwDBJsT8hAneWDfxmSkPfwSgquo6n?cluster=devnet), [Claim](https://explorer.solana.com/tx/5T1w426xdpf65StbfdqTXifoCN3vTx7XWPPg1nL7ozH8sE971sKSDxGyF9xJcDPBG8YkbsmSHRUTLbVo8DgaFhdg?cluster=devnet)) & Long Wild ([Market](https://explorer.solana.com/address/8vNSznmfZhjdhfKbjhhkxXRCJnuE7K8hVM6nnPY2JF8z?cluster=devnet), [Claim](https://explorer.solana.com/tx/4JbyfxTaZC6YiKGhrZvcjApAmb57VqCFjXH64yz81J9HnQyXow3dSSDMbeWiLRTwkaoLD73kRFRHtKN3CgNa2zws?cluster=devnet)) with single `0.0325 SOL` auto-prefund, Long->Short side switch without second drip, and `4/4` concurrent regression (`0` voids). See [evidence/FINAL_STATE.md](evidence/FINAL_STATE.md).

---

## Running Locally & Demo Scripts

```bash
cd app
npm install
# Set ADMIN_KEYPAIR (JSON secret key array) and RPC_URL (Devnet RPC) in app/.env.local
npm run dev
```

- **Instruction Verification:** `RPC_URL=https://varry.vercel.app/api/rpc node scripts/check_ix.mjs` verifies all 6 instruction builders against `app/src/idl/varry.json` and simulates them on Devnet.
- **Headless Real Epoch Runner:** `scripts/run_real_epoch.mjs` can be reused around demo recording and judging to crank a full 10-minute Pyth Devnet epoch from the CLI.

## Maintenance

- `scripts/settle_stale.mjs` scans for unsettled Devnet markets past `epoch_end + max_age_sec`, skips active markets, and submits permissionless `settle` instructions (max 1 tx/s, idempotent) using a low-balance janitor keypair so `locked_worst_case` stays freed. Run daily until Dec 15:

```bash
JANITOR_KEYPAIR_PATH=~/.config/varry/janitor.json node scripts/settle_stale.mjs
```

## Repository Structure

- `SPEC.md` — Locked protocol specification (v1.1 + v1.2)
- `REAL_VS_MOCKED.md` — Real vs. mocked component breakdown
- `program/` — Solana Anchor program (`C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`)
- `app/` — Next.js 14 App Router landing page & execution console
- `scripts/` — Reference math (`scripts/math/`), `check_ix.mjs`, and `run_real_epoch.mjs`
- `evidence/` — Probe logs and verified real-feed epoch records
