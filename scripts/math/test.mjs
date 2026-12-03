import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateSample,
  computeReturnPpm,
  computeRealizedVariance,
  computePayoff,
  requiredCollateral,
  settleEpoch,
  checkVaultSolvency,
  U128_MAX,
  I128_MAX,
  I128_MIN,
} from "./varry_math.mjs";

const PYTH_OWNER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

test("1. Duplicate publish_time rejected", () => {
  const res = validateSample({
    feedOwner: PYTH_OWNER,
    expectedOwner: PYTH_OWNER,
    publishTime: 1700000030n,
    lastPublishTime: 1700000030n,
    postingTime: 1700000035n,
    epochStart: 1700000000n,
    epochEnd: 1700000600n,
    price: 150_000_000_000n,
    exponent: -8,
    expectedExponent: -8,
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "NON_INCREASING_PUBLISH_TIME");
});

test("2. Stale sample (age over 45s) rejected", () => {
  const res = validateSample({
    feedOwner: PYTH_OWNER,
    expectedOwner: PYTH_OWNER,
    publishTime: 1700000000n,
    lastPublishTime: null,
    postingTime: 1700000046n, // 46s > 45s
    epochStart: 1700000000n,
    epochEnd: 1700000600n,
    price: 150_000_000_000n,
    exponent: -8,
    expectedExponent: -8,
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "STALE_SAMPLE");

  // Boundary: exact 45s is accepted
  const resBoundary = validateSample({
    feedOwner: PYTH_OWNER,
    expectedOwner: PYTH_OWNER,
    publishTime: 1700000000n,
    lastPublishTime: null,
    postingTime: 1700000045n,
    epochStart: 1700000000n,
    epochEnd: 1700000600n,
    price: 150_000_000_000n,
    exponent: -8,
    expectedExponent: -8,
  });
  assert.equal(resBoundary.ok, true);
});

test("3. Wrong owner rejected", () => {
  const res = validateSample({
    feedOwner: "11111111111111111111111111111111",
    expectedOwner: PYTH_OWNER,
    publishTime: 1700000010n,
    lastPublishTime: null,
    postingTime: 1700000015n,
    epochStart: 1700000000n,
    epochEnd: 1700000600n,
    price: 150_000_000_000n,
    exponent: -8,
    expectedExponent: -8,
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "WRONG_OWNER");
});

test("4. Zero returns (RV = 0) gives Long -S and Short +S", () => {
  const prices = Array(13).fill(150_000_000_000n);
  const strikeK = 100_000n;
  const size = 1_000_000n;
  const settled = settleEpoch({
    prices,
    strikeK,
    nMin: 12n,
    positions: [
      { id: "L", side: "long", size },
      { id: "S", side: "short", size },
    ],
  });
  assert.equal(settled.voided, false);
  assert.equal(settled.rv, 0n);
  assert.equal(settled.settledPositions[0].pnl, -size);
  assert.equal(settled.settledPositions[0].payout, 0n);
  assert.equal(settled.settledPositions[1].pnl, size);
  assert.equal(settled.settledPositions[1].payout, 4n * size);
});

test("5. Huge move above cap C = 4K clamps payoff at 3S (Long +3S, Short -3S)", () => {
  const prices = [
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
    110_000_000_000n,
    100_000_000_000n,
  ];
  const strikeK = 100_000n;
  const size = 1_000_000n;
  const settled = settleEpoch({
    prices,
    strikeK,
    nMin: 12n,
    positions: [
      { id: "L", side: "long", size },
      { id: "S", side: "short", size },
    ],
  });
  assert.equal(settled.voided, false);
  assert.ok(settled.rv > 4n * strikeK);
  assert.equal(settled.settledPositions[0].pnl, 3n * size);
  assert.equal(settled.settledPositions[0].payout, 4n * size);
  assert.equal(settled.settledPositions[1].pnl, -3n * size);
  assert.equal(settled.settledPositions[1].payout, 0n);
});

test("6. Fewer than N_min samples voids market and refunds collateral", () => {
  // 12 prices = 11 returns < N_min (12)
  const prices = Array.from({ length: 12 }, (_, i) => 150_000_000_000n + BigInt(i) * 100_000_000n);
  const size = 2_500_000n;
  const settled = settleEpoch({
    prices,
    strikeK: 100_000n,
    nMin: 12n,
    positions: [
      { id: "L", side: "long", size },
      { id: "S", side: "short", size },
    ],
  });
  assert.equal(settled.voided, true);
  assert.equal(settled.n, 11n);
  assert.equal(settled.settledPositions[0].pnl, 0n);
  assert.equal(settled.settledPositions[0].payout, requiredCollateral("long", size));
  assert.equal(settled.settledPositions[1].pnl, 0n);
  assert.equal(settled.settledPositions[1].payout, requiredCollateral("short", size));
});

test("7. Long and short payoffs sum to zero across arbitrary RV values", () => {
  const strikeK = 123_456n;
  const size = 7_654_321n;
  const rvs = [0n, 1n, strikeK / 2n, strikeK, 2n * strikeK, 4n * strikeK, 100n * strikeK];
  for (const rv of rvs) {
    const longPnl = computePayoff("long", size, rv, strikeK);
    const shortPnl = computePayoff("short", size, rv, strikeK);
    assert.equal(longPnl + shortPnl, 0n, `Non-zero sum at RV=${rv}`);
  }
});

test("8. Vault solvency refuses oversized position", () => {
  // Vault has 10_000_000 free balance, 2_000_000 open user Long (worst case 6_000_000)
  // Remaining capacity = 4_000_000 -> max new Long = 1_333_333
  const refused = checkVaultSolvency({
    vaultFreeBalance: 10_000_000n,
    openUserLongSize: 2_000_000n,
    openUserShortSize: 0n,
    newSide: "long",
    newSize: 1_333_334n,
  });
  assert.equal(refused.accepted, false);
  assert.equal(refused.reason, "EXCEEDS_VAULT_SOLVENCY_CAP");
  assert.equal(refused.maxAdditionalSize, 1_333_333n);

  const accepted = checkVaultSolvency({
    vaultFreeBalance: 10_000_000n,
    openUserLongSize: 2_000_000n,
    openUserShortSize: 0n,
    newSide: "long",
    newSize: 1_333_333n,
  });
  assert.equal(accepted.accepted, true);
});

test("9. No overflow at extreme valid prices (u128 / i128 bounds proof)", () => {
  // Realistic extreme: price = $1,000,000 with exp -8 (10^14) or i64::MAX (~9.22e18)
  // Max possible return if price jumps from 1 to 10^12 in one step:
  // r_k = 10^12 * 10^6 = 10^18 < I128_MAX (~1.7e38)
  // r_k^2 = 10^36 < U128_MAX (~3.4e38)
  const rExtreme = computeReturnPpm(1n, 1_000_000_000_000n);
  assert.ok(rExtreme <= I128_MAX && rExtreme >= I128_MIN);
  const rSq = rExtreme * rExtreme;
  assert.ok(rSq <= U128_MAX, `rSq=${rSq} must fit in u128`);

  // For any realistic SOL/USD price in i64 (e.g., $0.01 = 1_000_000 to $1,000,000 = 100_000_000_000_000):
  // Max single-step ratio <= 10^8 => r_k <= 10^14 => r_k^2 <= 10^28
  // Even summing 1,000,000 samples: sum(r_k^2) <= 10^34 << U128_MAX (3.4028e38).
  const rSolExtreme = computeReturnPpm(1_000_000n, 100_000_000_000_000n);
  const sumSq1000 = 1000n * (rSolExtreme * rSolExtreme);
  assert.ok(sumSq1000 <= U128_MAX);
});

test("10. Real probe vectors (evidence/pyth_probe1.jsonl) produce valid K, RV, and zero-sum payoffs", () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const vectors = JSON.parse(readFileSync(join(__dirname, "vectors.json"), "utf8"));
  assert.equal(vectors.total_raw_reads, 300);
  assert.equal(vectors.distinct_samples_count, 19);
  assert.equal(vectors.returns_count, 18);

  const summary = vectors.probe_summary;
  const k = BigInt(summary.strike_K_median_sq_ppm2);
  const rv = BigInt(summary.rv_ppm2);
  assert.ok(k > 0n);
  assert.ok(rv > 0n);
  assert.equal(BigInt(summary.cap_C_ppm2), 4n * k);

  const longPnl = BigInt(summary.settled.settledPositions[0].pnl);
  const shortPnl = BigInt(summary.settled.settledPositions[1].pnl);
  assert.equal(longPnl + shortPnl, 0n);
});
