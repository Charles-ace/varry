import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  computeReturnPpm,
  computeRealizedVariance,
  computeMeanSquaredReturn,
  settleEpoch,
  U128_MAX,
} from "./varry_math.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const probePath = join(__dirname, "..", "..", "evidence", "pyth_probe1.jsonl");

function bigIntReplacer(_key, value) {
  return typeof value === "bigint" ? value.toString() : value;
}

const rawLines = readFileSync(probePath, "utf8")
  .split(/\r?\n/)
  .filter((line) => line.trim().length > 0);

const seenPubTimes = new Map();
for (const line of rawLines) {
  const row = JSON.parse(line);
  if (!seenPubTimes.has(row.pub_time)) {
    seenPubTimes.set(row.pub_time, {
      pub_time: BigInt(row.pub_time),
      price_float: row.price,
      price_raw_e8: BigInt(Math.round(row.price * 1e8)),
      exponent: -8,
      first_read_index: row.i,
      wall_iso: row.wall_iso,
    });
  }
}

const probeSamples = Array.from(seenPubTimes.values()).sort((a, b) =>
  a.pub_time < b.pub_time ? -1 : a.pub_time > b.pub_time ? 1 : 0
);

const probePrices = probeSamples.map((s) => s.price_raw_e8);
const probeReturns = [];
for (let i = 1; i < probeSamples.length; i++) {
  const r = computeReturnPpm(probeSamples[i - 1].price_raw_e8, probeSamples[i].price_raw_e8);
  probeReturns.push({
    k: i,
    dt_sec: probeSamples[i].pub_time - probeSamples[i - 1].pub_time,
    p_prev: probeSamples[i - 1].price_raw_e8,
    p_curr: probeSamples[i].price_raw_e8,
    r_ppm: r,
    r_sq: r * r,
  });
}

const returnsArr = probeReturns.map((x) => x.r_ppm);
const probeRv = computeRealizedVariance(returnsArr);
const probeK = computeMeanSquaredReturn(returnsArr); // SPEC v1.1: MEAN of squared returns
const probeCapC = 4n * probeK;
const testSizeS = 10_000_000n; // 0.01 SOL in lamports

const probeSettled = settleEpoch({
  prices: probePrices,
  strikeK: probeK,
  nMin: 12n,
  positions: [
    { id: "probe_long", side: "long", size: testSizeS },
    { id: "probe_short", side: "short", size: testSizeS },
  ],
});

const zeroReturnPrices = Array(13).fill(6_500_000_000n);
const zeroSettled = settleEpoch({
  prices: zeroReturnPrices,
  strikeK: probeK,
  nMin: 12n,
  positions: [
    { id: "long_1", side: "long", size: testSizeS },
    { id: "short_1", side: "short", size: testSizeS },
  ],
});

const hugePrices = [
  100_000_000n,
  110_000_000n,
  100_000_000n,
  110_000_000n,
  100_000_000n,
  110_000_000n,
  100_000_000n,
  110_000_000n,
  100_000_000n,
  110_000_000n,
  100_000_000n,
  110_000_000n,
  100_000_000n,
];
const hugeSettled = settleEpoch({
  prices: hugePrices,
  strikeK: probeK,
  nMin: 12n,
  positions: [
    { id: "long_1", side: "long", size: testSizeS },
    { id: "short_1", side: "short", size: testSizeS },
  ],
});

const voidPrices = Array.from({ length: 12 }, (_, i) => 6_500_000_000n + BigInt(i) * 1_000_000n);
const voidSettled = settleEpoch({
  prices: voidPrices,
  strikeK: probeK,
  nMin: 12n,
  positions: [
    { id: "long_1", side: "long", size: testSizeS },
    { id: "short_1", side: "short", size: testSizeS },
  ],
});

const extremeR = computeReturnPpm(1n, 1_000_000_000_000n); // clamped to +1,000,000
const extremeRv = computeRealizedVariance([extremeR]);

const vectors = {
  spec_version: "1.1",
  source_probe_file: "evidence/pyth_probe1.jsonl",
  total_raw_reads: rawLines.length,
  distinct_samples_count: probeSamples.length,
  returns_count: probeReturns.length,
  probe_samples: probeSamples,
  probe_returns: probeReturns,
  probe_summary: {
    rv_ppm2: probeRv,
    strike_K_mean_sq_ppm2: probeK,
    cap_C_ppm2: probeCapC,
    test_size_S_lamports: testSizeS,
    settled: probeSettled,
  },
  synthetic_vectors: {
    zero_returns: {
      prices: zeroReturnPrices,
      strikeK: probeK,
      result: zeroSettled,
    },
    huge_move_above_cap: {
      prices: hugePrices,
      strikeK: probeK,
      capC: probeCapC,
      result: hugeSettled,
    },
    void_below_n_min: {
      prices: voidPrices,
      strikeK: probeK,
      nMin: 12n,
      result: voidSettled,
    },
    clamped_extreme_return: {
      p0: 1n,
      p1: 1_000_000_000_000n,
      r_ppm_clamped: extremeR,
      rv: extremeRv,
      u128_max: U128_MAX,
      fits_u128: extremeRv <= U128_MAX,
    },
  },
};

const outPath = join(__dirname, "vectors.json");
writeFileSync(outPath, JSON.stringify(vectors, bigIntReplacer, 2) + "\n", "utf8");
console.log(
  `Wrote ${outPath} | raw_reads=${rawLines.length} distinct=${probeSamples.length} N=${probeReturns.length} RV=${probeRv} K=${probeK} C=${probeCapC}`
);
