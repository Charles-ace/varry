# Varry (VarPerp)

Varry is a Solana Devnet volatility market where you bet on **how wild SOL's price gets, not which way it goes**. **Long Wild** wins if SOL swings more than the strike line over a fixed epoch; **Short Wild** wins if it stays calmer. An on-chain Anchor program (`C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`) measures realized variance directly from price samples, enforces bounded zero-sum payoffs (`-1×` to `+3×` collateralized upfront), and automatically voids and refunds everyone if feed coverage breaks.

- **Live App:** https://varry.vercel.app (Landing `/` · Console `/app`)
- **Program ID (Devnet):** `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`

---

## Judge Path (Under 2 Minutes)

1. Open **https://varry.vercel.app/app** — a throwaway Devnet practice wallet is automatically created in your browser (`New Wallet` resets it anytime).
2. Keep the default **Long Wild** and **0.01 SOL** size, then click **Top up 0.0122 SOL** in the header (sends only what one game needs, with `0.05 SOL` max UI cap).
3. Click **Start Demo Game** in the **90-Second Fast Demo** card and confirm the join tx.
4. Watch live ticks plot on the SVG chart as the **Swing Score** updates against the line (`956,243`).
5. After the 90-second window + 12-second grace period, click **Settle Round**, then **Claim Payout**, and inspect every Devnet Explorer link in the **Demo Transaction Log**.
   *(Optional: check **Skip demo ticks (test void refund)** before starting a demo round to verify automatic VOID & full refund.)*

---

## REAL vs. MOCKED

| Component | Status | Details |
|---|---|---|
| **Network** | **REAL** | Solana Devnet only (no mainnet transactions). |
| **On-chain math & settlement** | **REAL** | Identical across both modes: integer ppm returns, realized variance `RV`, void rule `N < 12`, strike `K = 956,243`, cap `C = 4K`, payoff clamping `[-1, 3]`, collateral `S` / `3S`, vault solvency checks, permissionless sampling and settlement. |
| **10m Real Mode price feed** | **REAL** | Reads live Pyth sponsored SOL/USD `PriceUpdateV2` account (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`) on Devnet. |
| **90s Fast Demo price feed** | **MOCKED** | Program-owned demo feed account written every ~5s by the app server so judges can finish a complete round in ~2 minutes. |
| **Counterparty & SOL** | **MOCKED / PLAY** | Seeded Devnet vault backs every bet; all balances are free Devnet play SOL. |

---

## Trust Notes

- **Admin sets the strike:** Strike `K = 956,243 ppm²` (from the Pyth Devnet probe mean) is configured by the admin at market creation.
- **Void on feed stall:** If fewer than `12` returns arrive, if any gap exceeds `max_gap_sec` (`45s` Real / `12s` Demo), or if start/end coverage is missed, the market settles as **VOID** and refunds 100% of every player's collateral.
- **Real Mode tab requirement:** Real Mode needs the `/app` browser tab open for ~12 minutes so `/api/real/crank` can post live Pyth updates; if it closes and misses coverage, the game voids and everyone is refunded.
- **Practice money only:** Devnet SOL only — zero real financial value.

---

## Evidence & Verified Runs

- **Phase 0 Pyth Probe:** [evidence/probe_report.md](evidence/probe_report.md) · [evidence/pyth_probe1.jsonl](evidence/pyth_probe1.jsonl) · [evidence/pyth_account_sample.b64](evidence/pyth_account_sample.b64)
- **Phase 1C First Real-Feed Epoch (`real_epoch_1`):** [evidence/real_epoch_1.jsonl](evidence/real_epoch_1.jsonl) (19 samples, `RV = 1,536,400`, Long & Short settled/claimed)
- **Phase 2B Fast Demo Run:** Market [`2D3miXv6U7i4LVdp3a6TBDcMTKTQ2R29N2AboyBUNHn7`](https://explorer.solana.com/address/2D3miXv6U7i4LVdp3a6TBDcMTKTQ2R29N2AboyBUNHn7?cluster=devnet) — 13 samples (`N=12`), `RV = 2,647,534` vs `K = 956,243`, Long Wild won (`0.0122 SOL -> 0.0293 SOL`), [Settle Tx](https://explorer.solana.com/tx/2CWGy3GHCauijC1ZGsmWRLDoPuJQWXL3WkbetSB6jAuVckQJ83fkA39UG9j6sCM2p749bahhQADk1hVHmFfNpMnX?cluster=devnet), [Claim Tx](https://explorer.solana.com/tx/63kMKfJeG6RsDGaaRJceZiesRo6cFKdZmyRu5DPx82L7DHrVjULhvRWjy9Pf4evLkqcZzLxMk9boLzzUQoy992hH?cluster=devnet)
- **Phase 2B Live Real Mode Epoch (`ID 1796516114`):** Market [`97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K`](https://explorer.solana.com/address/97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K?cluster=devnet) — 29 Pyth samples (`N=28`), `RV = 549,113` vs `K = 956,243`, [Settle Tx](https://explorer.solana.com/tx/5Sbkcp2yvg94F8uNZME9BC3noRUMFRCzGULMwtqKhyJiCPpgJGivyKFuLe6McygtjeQeCskhP1GFcPcdayRcKJKH?cluster=devnet)
- **Phase 2B Void Demo Run (`Skip demo ticks`):** Market [`F1iZpSfUGb7SihZVHSZjiZyiAE7RgpHzpfQKEM5Sgbtf`](https://explorer.solana.com/address/F1iZpSfUGb7SihZVHSZjiZyiAE7RgpHzpfQKEM5Sgbtf?cluster=devnet) — 0 samples, [Settle Tx (VOID)](https://explorer.solana.com/tx/2dQKeuGQPAxUCLBda2nEpq3bfFZE3BoPdgqPhfYB3ekVYquNtdecEjvQiEeMq2ByNxYRL2zppKPyiZv1fZJmCfW5?cluster=devnet), [Claim Refund Tx](https://explorer.solana.com/tx/4nhU8CnKQb6JHpeuGsm2pct36uNjqKxGthGb2ByDbG4HWhSnST7zdUrA4amAhzzd9isn7apBm6m32f67zFcybAPH?cluster=devnet)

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

## Repository Structure

- `SPEC.md` — Locked protocol specification (v1.1 + v1.2)
- `REAL_VS_MOCKED.md` — Real vs. mocked component breakdown
- `program/` — Solana Anchor program (`C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`)
- `app/` — Next.js 14 App Router landing page & execution console
- `scripts/` — Reference math (`scripts/math/`), `check_ix.mjs`, and `run_real_epoch.mjs`
- `evidence/` — Probe logs and verified real-feed epoch records
