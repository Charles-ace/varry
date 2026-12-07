# REAL vs. MOCKED Components

## REAL
- **Network:** Solana Devnet only (no mainnet transactions).
- **Price Feed (REAL mode):** Pyth sponsored SOL/USD `PriceUpdateV2` account on devnet (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`), owned by receiver program (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), read over RPC only.
- **Math & Settlement Rules:** Rules and math are identical in both modes (ppm returns, realized variance `RV`, cap `C = 4 * K`, payoff clamping `[-1, 3]`, collateral `S` / `3S`, vault solvency checks, permissionless sampling and settlement), while per-round settings differ: Real Mode voids if fewer than `12` returns (`K = 956,243`, `max_gap` adaptive `31s–45s`); Demo Mode voids if fewer than `6` returns (`K = 1,471,782`, `max_gap = 25s`).

## MOCKED
- **Price Source (FAST DEMO mode):** A labeled demo feed account written about every 4.5 seconds by our own server script (90-second epoch, `n_min = 6`, `max_gap = 25s`, `K = 1,471,782`). Only the price source is mocked; math and rules are real.
- **Counterparty:** A seeded demo vault takes the other side of every position, labeled `"Seeded Demo Counterparty"`.
