# REAL vs. MOCKED Components

## REAL
- **Network:** Solana Devnet only (no mainnet transactions).
- **Price Feed (REAL mode):** Pyth sponsored SOL/USD `PriceUpdateV2` account on devnet (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`), owned by receiver program (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), read over RPC only.
- **Math & Settlement Rules:** Identical across both modes (ppm returns, realized variance `RV`, void rule `N < N_min`, strike `K`, cap `C = 4 * K`, payoff clamping `[-1, 3]`, collateral `S` / `3S`, vault solvency checks, permissionless sampling and settlement).

## MOCKED
- **Price Source (FAST DEMO mode):** A labeled demo feed account written every 5 seconds by our own script (90-second epoch, `N_min = 12`). Only the price source is mocked; math and rules are real.
- **Counterparty:** A seeded demo vault takes the other side of every position, labeled `"Seeded Demo Counterparty"`.
