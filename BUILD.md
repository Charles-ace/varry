# Varry On-Chain Program Build Guide

## Toolchain Versions
- **Solana / Agave CLI:** `solana-cli 4.4.2` (`client:Agave`)
- **Anchor CLI:** `anchor-cli 0.30.1`
- **Cargo (SBF toolchain):** `1.75.0-dev`
- **Program ID:** `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`
- **ProgramData Address:** `8kkDwov9UtQrwjBfo246k9NuvyTBQQxubnvYSbXf2Bv9`

## Dependency Pins (`Cargo.lock`)
Because Agave `4.4.2`'s SBF toolchain bundles Cargo `1.75.0` (which does not support `edition2024` or newer `rustc` MSRVs), `Cargo.lock` (`version = 3`) pins the following transitive crates so `anchor build` succeeds cleanly:
- `blake3 = 1.5.5` (avoids `cpufeatures 0.3.1` / `edition2024`)
- `cpufeatures = 0.2.17`
- `proc-macro-crate = 3.2.0` (avoids `toml_edit 0.25` / `toml_datetime 1.1.3` / `edition2024`)
- `zeroize_derive = 1.4.2`
- `indexmap = 2.7.1` (`hashbrown = 0.15.5`)
- `jobserver = 0.1.32`
- `unicode-segmentation = 1.12.0`
- `borsh = 1.5.5` (`borsh-derive = 1.5.7`)

## Build Command
```bash
anchor build -- --locked
```

## Binary Hashes & Reproducibility Note
- **Deployed on-chain SHA-256 (`solana program dump C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`):**  
  `835397dd5cdd82f9f0e84fecd101179ce3fefd3f58badbf69e39c4bde462aae3`
- **Fresh rebuild from source (`target/deploy/varry.so` at commit `fb8518b` + pinned `Cargo.lock`):**  
  `b5d67de45f8aa84e5f7cbe009acbd91742fdc51f06823c93908d62b36b1b8c58`

**Note:** Deployed hash `835397dd5cdd82f9f0e84fecd101179ce3fefd3f58badbf69e39c4bde462aae3`, built from source at commit `fb8518b` (with updated `Cargo.lock` pins) — **rebuild is not bit-identical** (and is not claimed as a reproducible build) because transitive crate versions were updated to satisfy Cargo `1.75.0` and `anchor build` was not run inside a deterministic `solana-verify` Docker image.
