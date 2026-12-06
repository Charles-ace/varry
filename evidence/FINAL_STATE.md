# Varry — Final Frozen State

- **Date & Time:** 2026-12-06 19:10:00 CET (`2026-12-06T18:10:00Z`)
- **Live URL:** https://varry.vercel.app
- **Vercel Deployment ID:** `dpl_3rnqWVwoCLg6g4XNj8P82dTgg6MK` (`https://varry-oo3aalz8k-akpancharlze01-3992s-projects.vercel.app`)
- **Frozen App Git Commit:** `edc984a7e8d5f1e59f8527f13609a1a49eea0cb` (`edc984a` on `master`)

## On-Chain Program (Frozen)
- **Cluster:** Solana Devnet
- **Program ID:** `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`
- **ProgramData:** `8kkDwov9UtQrwjBfo246k9NuvyTBQQxubnvYSbXf2Bv9`
- **Upgrade Authority:** `none` (permanently frozen)
- **Freeze Tx:** [`3SrFWdt95kfyR3KpT1iM5mhwu2Gbu99GEuDJtLYa6M5htwmVc4DpeQMtBSQJtQg9enHGczP4v1CZmtE4fqeT39yc`](https://explorer.solana.com/tx/3SrFWdt95kfyR3KpT1iM5mhwu2Gbu99GEuDJtLYa6M5htwmVc4DpeQMtBSQJtQg9enHGczP4v1CZmtE4fqeT39yc?cluster=devnet)
- **Deployed Program SHA-256:** `835397dd5cdd82f9f0e84fecd101179ce3fefd3f58badbf69e39c4bde462aae3`

## Market Settings
- **90s Fast Demo:**
  - `n_min`: `6` returns (`7` samples)
  - `max_gap_sec`: `25`
  - `max_age_sec`: `12`
  - `strike_k`: `1,471,782`
  - Lead / Window: `20s` lead, `90s` window, `4.5s` client tick interval
  - Concurrency guard: max `4` active demo markets (returns `503` `"The demo is busy, try again in a minute."` + Retry button beyond `4`)
  - Auto-prefund: `32,500,000` lamports (`0.0325 SOL` — covers Short Wild `3x` collateral at `0.01 SOL` default + rent + fees; `0.05 SOL` UI cap)
- **10m Real Mode:**
  - Feed: Pyth Devnet SOL/USD `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` (owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`)
  - `n_min`: `12` returns
  - `max_gap_sec`: adaptive `clamp(round(1.6 * cadence), 25, 45)` (`45s` fallback)
  - `max_age_sec`: `45`
  - `strike_k`: `956,243`
  - Lead / Window: `90s` join lead, `600s` (`10m`) window, `12m` creation cooldown

## Balances (Observed After Phase 2L Maintenance)
- **Admin Wallet (`B6VNgL975XuUXTmYVsGgF2C9BsbSRnTht1sQxN5WSvec`):** `7.079091644 SOL` (`7,079,091,644` lamports)
- **Vault PDA (`Boo3VZr982bj2222jN19BvDvTtGsuc2rnLs3J4FnQDf5`):**
  - Total balance: `4.168059177 SOL` (`4,168,059,177` lamports)
  - `locked_worst_case`: `102,000,000` lamports (`0.102000000 SOL`)
  - Free balance: `4.066059177 SOL` (`4,066,059,177` lamports)
