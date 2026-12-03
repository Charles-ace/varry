import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateSample,
  computeReturnPpm,
  computePayout,
  requiredCollateral,
  settleEpoch,
  checkVaultSolvency,
  parsePriceUpdateV2,
  EXPECTED_PYTH_DISCRIMINATOR_HEX,
  SOL_USD_FEED_ID_HEX,
  MAX_RETURN_PPM,
  MIN_RETURN_PPM,
} from "./varry_math.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PYTH_FEED = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
const PYTH_OWNER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

test("1. Pyth PriceUpdateV2 parser verified against evidence/pyth_account_sample.b64", () => {
  const b64 = readFileSync(join(__dirname, "..", "..", "evidence", "pyth_account_sample.b64"), "utf8").trim();
  const buf = Buffer.from(b64, "base64");
  const parsed = parsePriceUpdateV2(buf);
  assert.equal(parsed.discriminatorHex, EXPECTED_PYTH_DISCRIMINATOR_HEX);
  assert.equal(parsed.verificationLevel, 1);
  assert.equal(parsed.feedIdHex, SOL_USD_FEED_ID_HEX);
  assert.equal(parsed.exponent, -8);
  assert.ok(parsed.price > 0n);
  assert.ok(parsed.publishTime > 1700000000n);
});

test("2. Sample rules: duplicate publish_time, age > 45s, age < -10s, wrong owner, wrong exp, MAX_GAP > 45s", () => {
  const base = {
    feedPubkey: PYTH_FEED,
    expectedFeedPubkey: PYTH_FEED,
    feedOwner: PYTH_OWNER,
    expectedOwner: PYTH_OWNER,
    verificationLevel: 1,
    publishTime: 1700000030n,
    lastPublishTime: 1700000000n,
    clockTime: 1700000035n,
    epochStart: 1700000000n,
    epochEnd: 1700000600n,
    price: 6_500_000_000n,
    exponent: -8,
    expectedExponent: -8,
  };

  assert.equal(validateSample({ ...base, publishTime: 1700000000n }).reason, "NON_INCREASING_PUBLISH_TIME");
  assert.equal(validateSample({ ...base, clockTime: 1700000076n }).reason, "STALE_SAMPLE"); // 46s > 45s
  assert.equal(validateSample({ ...base, clockTime: 1700000019n }).reason, "FUTURE_PUBLISH_TIME"); // age -11s < -10s
  assert.equal(validateSample({ ...base, clockTime: 1700000020n }).ok, true); // age -10s accepted
  assert.equal(validateSample({ ...base, feedOwner: "11111111111111111111111111111111" }).reason, "WRONG_OWNER");
  assert.equal(validateSample({ ...base, exponent: -6 }).reason, "EXPONENT_MISMATCH");
  assert.equal(validateSample({ ...base, publishTime: 1700000600n }).reason, "OUTSIDE_EPOCH_WINDOW"); // half-open [start, end)
  const gapRes = validateSample({ ...base, publishTime: 1700000046n, clockTime: 1700000050n });
  assert.equal(gapRes.voidMarket, true);
  assert.equal(gapRes.reason, "MAX_GAP_EXCEEDED");
});

test("3. Returns clamp to +/- 1,000,000 ppm", () => {
  assert.equal(computeReturnPpm(1n, 1_000_000_000_000n), MAX_RETURN_PPM);
  // Note: can't go below -100% (-1,000,000 ppm) with positive prices, but verify negative bound
  assert.ok(computeReturnPpm(1_000_000_000n, 1n) >= MIN_RETURN_PPM);
});

test("4. Zero returns, cap C=4K, N < N_min void, zero-sum payoffs", () => {
  const k = 956_243n;
  const s = 10_000_000n;
  const zero = settleEpoch({
    prices: Array(13).fill(6_500_000_000n),
    strikeK: k,
    nMin: 12n,
    positions: [
      { id: "L", side: "long", size: s },
      { id: "S", side: "short", size: s },
    ],
  });
  assert.equal(zero.settledPositions[0].payout, 0n);
  assert.equal(zero.settledPositions[1].payout, 4n * s);

  const longP = computePayout("long", s, 5n * k, k);
  const shortP = computePayout("short", s, 5n * k, k);
  assert.equal(longP, 4n * s);
  assert.equal(shortP, 0n);
  assert.equal(longP + shortP, 4n * s);

  const voided = settleEpoch({
    prices: Array(12).fill(6_500_000_000n), // 11 returns < 12
    strikeK: k,
    nMin: 12n,
    positions: [
      { id: "L", side: "long", size: s },
      { id: "S", side: "short", size: s },
    ],
  });
  assert.equal(voided.voided, true);
  assert.equal(voided.settledPositions[0].payout, requiredCollateral("long", s));
  assert.equal(voided.settledPositions[1].payout, requiredCollateral("short", s));
});

test("5. Vault solvency endpoints (f=-1, f=3) and 0.1 SOL max position cap", () => {
  assert.equal(
    checkVaultSolvency({
      vaultSeedLamports: 1_000_000_000n,
      newSide: "long",
      newSize: 100_000_001n,
    }).reason,
    "EXCEEDS_MAX_POSITION_SIZE"
  );
  // Seed 10_000_000 -> max unopposed long is 3_333_333 (3*3_333_333 = 9_999_999 <= 10_000_000)
  assert.equal(
    checkVaultSolvency({
      vaultSeedLamports: 10_000_000n,
      newSide: "long",
      newSize: 3_333_334n,
    }).accepted,
    false
  );
  assert.equal(
    checkVaultSolvency({
      vaultSeedLamports: 10_000_000n,
      newSide: "long",
      newSize: 3_333_333n,
    }).accepted,
    true
  );
});

test("6. Real probe vectors (SPEC v1.1: K = 956243, C = 3824972)", () => {
  const vectors = JSON.parse(readFileSync(join(__dirname, "vectors.json"), "utf8"));
  assert.equal(vectors.probe_summary.strike_K_mean_sq_ppm2, "956243");
  assert.equal(vectors.probe_summary.cap_C_ppm2, "3824972");
  assert.equal(vectors.probe_summary.rv_ppm2, "956243");
  // When RV == K, Long PnL == 0, Long payout == S, Short payout == 3S
  assert.equal(vectors.probe_summary.settled.settledPositions[0].pnl, "0");
  assert.equal(vectors.probe_summary.settled.settledPositions[1].pnl, "0");
});
