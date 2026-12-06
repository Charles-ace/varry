# Program Freeze Checklist (`C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`)

> **WARNING:** Making a Solana program immutable is **irreversible**. Do NOT run these commands until all preconditions below are verified.

## Preconditions
- [ ] All Phase 1C Anchor tests pass (`12/12` green) and all Phase 2D E2E runs (Fast Demo, Real Mode, Void/Play again) are green.
- [ ] Last program upgrade is complete (Phase 1C upgrade at `C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi`).
- [ ] Deployed on-chain bytecode matches the repository build (`program/src/` in `master`).

## 1. Inspect Current Upgrade Authority
```bash
solana program show C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi --url devnet
```
Expected: `Authority: B6VNgL975XuUXTmYVsGgF2C9BsbSRnTht1sQxN5WSvec`

## 2. Freeze Program (Set Upgrade Authority to None)
```bash
solana program set-upgrade-authority C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi \
  --final \
  --keypair ~/.config/solana/varry-devnet.json \
  --url devnet
```

## 3. Verify Immutability & Bytecode Hash
```bash
solana program show C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi --url devnet
```
Expected output must include:
```text
Program Id: C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi
Owner: BPFLoaderUpgradeab1e11111111111111111111111
Authority: none
```

Dump the deployed program and compare its SHA-256 hash against the repo build (`target/deploy/varry.so`):
```bash
solana program dump C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi deployed.so --url devnet
sha256sum deployed.so target/deploy/varry.so
```
Expected: both SHA-256 digests match identically.

## 4. Update `/evidence` Page After Freeze
In `app/src/app/evidence/page.tsx`, update:
- `<span className="pill pill-butter">Upgrade Authority: Freeze pending</span>` -> `<span className="pill pill-mint">Upgrade Authority: none (Immutable)</span>`
- Update the description text to include the freeze transaction signature and date, then redeploy to Vercel (`cd app && vercel --prod --yes`) and push to `master`.
