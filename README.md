# Varry (VarPerp)

A bet on how wild the price gets, not which way it goes. Long Wild wins if realized movement over a fixed epoch is bigger than the strike. Short Wild wins if it is calmer. The program measures movement itself from price samples, so nobody decides the result.

## Repository Structure

- `README.md` — Project overview and structure
- `SPEC.md` — Locked mechanism and protocol specification
- `REAL_VS_MOCKED.md` — Explicit classification of real vs. mocked components
- `evidence/` — Probe logs and verification reports
- `program/` — Solana Anchor program
- `app/` — Frontend application (out of scope in Phase 0)
- `scripts/` — Reference math, test vectors, and tooling (`scripts/math/`)
