# Varry — Pyth Devnet & Ecosystem Probe Reports

## 1. Probe 1 Verdict: **PARTIAL**

### Program ID & Account Verification (Pyth Official Docs)
* **Receiver Program ID Confirmed:** `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` (`Pyth Core` Solana Receiver, same on Mainnet & Devnet) — **OBSERVED** on [docs.pyth.network/pro/contract-addresses](https://docs.pyth.network/pro/contract-addresses) (and [use-prices-on-blockchain/solana](https://docs.pyth.network/price-feeds/use-real-time-data/solana.mdx)).
  * *Note on `2e5gZD3suxgJgkCg4pkoogxDKszy1SAwokz8mNeZUj4M`:* **NOT FOUND** in Pyth's contract-addresses doc as a Pyth receiver program (that address is an example consumer Anchor program ID in `pyth-solana-receiver-sdk` docs).
* **Account Tested on Solana Devnet:** `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
  * **Account Type:** `PriceUpdateV2` (134 bytes, owned by `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, `feed_id = 0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` = `SOL/USD`) — **OBSERVED** via `getAccountInfo` on `https://api.devnet.solana.com`.
  * **Doc Note:** Pyth's `sponsored-feeds` doc URL redirected to Pyth Pro overview (`docs.pyth.network/pro`); `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` was confirmed as the sponsored `SOL/USD` `PriceUpdateV2` account via **CLAIMED** ecosystem docs (`stackexchange.com` / `dune.com`) and **OBSERVED** live on Devnet.

### 10-Minute Devnet RPC Poll Results (`https://api.devnet.solana.com`, every 2s)
* **Total Reads:** `300` (`ERRORS: 0`) — **OBSERVED** (`pyth_probe1.jsonl`)
* **Distinct Price Updates `(pub_time, price)`:** `19` (`DISTINCT_PUB_TIMES: 19`, ~1 update every ~31.6s) — **OBSERVED**
* **Longest Gap Between Updates:** `33` seconds — **OBSERVED** (fails `< 30s` PASS bar)
* **Median Age (`wall_clock - publish_time`):** `16.638` seconds (min `-0.362s`, max `32.639s`) — **OBSERVED** (fails `< 10s` PASS bar)
* **Stale / Non-Trading Reads:** `0` non-Full verification reads (`verif = 1` on all 300 reads); `18` reads had `age > 30s` — **OBSERVED**
* **Sample Raw Log Lines (`OBSERVED`):**
  * First: `{"i": 0, "wall_iso": "2026-12-03T10:28:34.638394+00:00", "price": 65.48507571, "conf": 0.03272986, "pub_time": 1796293706, "slot": 528994135, "posted_slot": 528994102, "verif": 1, "age": 8.638}`
  * Last: `{"i": 299, "wall_iso": "2026-12-03T10:38:32.638238+00:00", "price": 64.99909530, "conf": 0.02793864, "pub_time": 1796294282, "slot": 528996615, "posted_slot": 528996492, "verif": 1, "age": 30.638}`

---

## 2. Probe 2 Verdict: **CLOSE FOUND** (0 `SAME` Found)

### Solana Ecosystem & Hackathon Hits
* **Watt Protocol** — `https://colosseum.com/projects/watt` (returned 404 on direct fetch; **CLAIMED** via `colosseum.com` / `solana.com` / `solanafloor.com` search).
  * *What it does:* "Volatility farming" protocol (5th in DeFi, Solana Radar Hackathon) that wraps SPL tokens with Token-2022 `TransferFee` to harvest yield from DEX arbitrage.
  * *How it settles:* Continuous DEX pool arbitrage & transfer-fee yield accrual.
  * *Status:* Live / Colosseum Cohort 2 (**CLAIMED**).
  * *Match:* **CLOSE** (different mechanism: DEX transfer-fee arbitrage yield, not a fixed-epoch realized variance swap).
* **Zeta Markets** — `zeta.markets` (**CLAIMED** via `solanacompass.com` / search).
  * *What it does:* Solana orderbook-based margined options and perpetuals DEX.
  * *How it settles:* Options/perps CLOB margin settlement at expiry or close.
  * *Status:* Live (**CLAIMED**).
  * *Match:* **CLOSE** (lets traders express implied/realized vol views via options, not a pure realized-variance swap).
* **Hxro Network** — (**CLAIMED** via search).
  * *What it does:* Solana derivatives liquidity layer for parimutuel and short-dated binary risk products.
  * *How it settles:* Parimutuel/binary expiry settlement.
  * *Status:* Live (**CLAIMED**).
  * *Match:* **CLOSE** (short-dated directional/binary brackets, not squared log-return variance).
* **Dual Finance** — (**CLAIMED** via `alchemy.com` / search).
  * *What it does:* Structured staking options vaults on Solana capturing implied volatility skew.
  * *How it settles:* Option vault expiry settlement.
  * *Status:* Live (**CLAIMED**).
  * *Match:* **CLOSE** (covered-call/staking options, not realized-variance swaps).
* **Drift Protocol / Velocity** — [docs.drift.trade](https://docs.drift.trade/) (**OBSERVED**).
  * *What it does:* Cross-margin perpetual futures exchange and money market on Solana.
  * *How it settles:* Hourly variable funding + mark-to-market perp margin.
  * *Status:* Live (**OBSERVED**).
  * *Match:* **CLOSE** (directional perps used for delta-hedging, not variance swaps).
* **Perps & Prediction Markets Hackathon Submissions** — [hackathons.solana.com/hackathons/perps-and-prediction-markets/projects](https://hackathons.solana.com/hackathons/perps-and-prediction-markets/projects) (**OBSERVED** via browser).
  * *Result:* `84` submissions counted, **`0` publicly visible** (*"No public projects yet. Projects become visible after the submission period ends."*). Matching vol/variance entries visible: **0**.

### Non-Solana Reference Hit (Engine Reference Only)
* **Feldmex Variance Swaps** — `https://devpost.com/software/feldmex-variance-swaps` / `https://github.com/MaxFeldman1/oracles-chainlink` (404 on `master/README.md`; **CLAIMED** via `devpost.com` / `chain.link` search).
  * *What it does:* Chainlink Virtual Hackathon 2020 (Ethereum) on-chain variance swap minting/burning long & short variance tokens.
  * *How it settles:* Chainlink Price Feeds time-series variance handler contract.
  * *Status:* Hackathon project (**CLAIMED**).
  * *Match:* **SAME mechanism on Ethereum** (2020 Chainlink hackathon, not on Solana).

---

## 3. Anything Surprising

1. **Pyth Devnet sponsored feed (`7UVimff...`) updates every ~31–33 seconds, not every 400ms–10s** — so a **30–60s** sampling cadence works cleanly at $0 with zero Hermes API key, whereas a 10s cadence would mostly read duplicate `publish_time`s.
2. **Pyth docs confirm `August 26, 2026` Hermes API key enforcement** (`docs.pyth.network/llms-price-feeds-core.txt`), while `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` remains permissionless to read on-chain via RPC.
3. **Current hackathon submissions (`84`) are hidden until Dec 8** on `hackathons.solana.com`, so we cannot verify if any of the 84 current entrants are building a variance swap.
