# Real Epoch Gap & Cadence Analysis (Run B)

- **Market PDA:** `97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K` (ID `1796516114`)
- **Samples accepted:** 29 (`N = 28` returns)
- **Consecutive sample gaps (`blockTime` deltas across 20s crank loop):**
  - **Min gap:** 21s
  - **Median gap:** 21s
  - **p95 gap:** 22s
  - **Max gap:** 22s
  - **Mean cadence:** 21.2s

All 28 consecutive gaps stayed well under `max_gap_sec = 45s`. Because the browser cranks every ~20s and Pyth Devnet updates roughly every ~1–20s, skipping a single update only triggers `VOID` if two consecutive gaps together exceed `45s` (or if start/end coverage misses the 45s window).
