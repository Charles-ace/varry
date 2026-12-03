/**
 * Varry (VarPerp) Reference Math Implementation (BigInt) — SPEC v1.1
 */

export const PPM_SCALE = 1_000_000n;
export const MAX_RETURN_PPM = 1_000_000n;
export const MIN_RETURN_PPM = -1_000_000n;
export const MAX_SAMPLE_AGE_SEC = 45n;
export const MIN_SAMPLE_AGE_SEC = -10n; // allows small negative skew down to -10s
export const MAX_GAP_SEC = 45n;
export const DEFAULT_N_MIN = 12n;
export const MAX_POSITION_SIZE_LAMPORTS = 100_000_000n; // 0.1 SOL

export const EXPECTED_PYTH_DISCRIMINATOR_HEX = "22f123639d7ef4cd";
export const SOL_USD_FEED_ID_HEX =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

export const U128_MAX = (1n << 128n) - 1n;
export const I128_MAX = (1n << 127n) - 1n;
export const I128_MIN = -(1n << 127n);

/**
 * Parse a 134-byte Pyth PriceUpdateV2 account buffer by exact byte offsets.
 * Requires verification_level == 1 (Full).
 */
export function parsePriceUpdateV2(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 133) {
    throw new Error("Invalid PriceUpdateV2 buffer length");
  }
  const discriminatorHex = buf.subarray(0, 8).toString("hex");
  const verificationLevel = buf[40];
  if (verificationLevel !== 1) {
    throw new Error(`Verification level must be Full (1), got ${verificationLevel}`);
  }
  const feedIdHex = buf.subarray(41, 73).toString("hex");
  const price = buf.readBigInt64LE(73);
  const conf = buf.readBigUInt64LE(81);
  const exponent = buf.readInt32LE(89);
  const publishTime = buf.readBigInt64LE(93);
  const prevPublishTime = buf.readBigInt64LE(101);
  const emaPrice = buf.readBigInt64LE(109);
  const emaConf = buf.readBigUInt64LE(117);
  const postedSlot = buf.readBigUInt64LE(125);

  return {
    discriminatorHex,
    verificationLevel,
    feedIdHex,
    price,
    conf,
    exponent,
    publishTime,
    prevPublishTime,
    emaPrice,
    emaConf,
    postedSlot,
  };
}

/**
 * Validate a price sample against SPEC v1.1 rules.
 */
export function validateSample({
  feedPubkey,
  expectedFeedPubkey,
  feedOwner,
  expectedOwner,
  verificationLevel = 1,
  publishTime,
  lastPublishTime,
  clockTime,
  epochStart,
  epochEnd,
  price,
  exponent,
  expectedExponent,
}) {
  if (feedPubkey !== expectedFeedPubkey) {
    return { ok: false, voidMarket: false, reason: "WRONG_FEED_ACCOUNT" };
  }
  if (feedOwner !== expectedOwner) {
    return { ok: false, voidMarket: false, reason: "WRONG_OWNER" };
  }
  if (verificationLevel !== 1) {
    return { ok: false, voidMarket: false, reason: "NOT_FULL_VERIFICATION" };
  }
  if (typeof price !== "bigint" || price <= 0n) {
    return { ok: false, voidMarket: false, reason: "INVALID_PRICE" };
  }
  if (exponent !== expectedExponent) {
    return { ok: false, voidMarket: false, reason: "EXPONENT_MISMATCH" };
  }
  if (publishTime < epochStart || publishTime >= epochEnd) {
    return { ok: false, voidMarket: false, reason: "OUTSIDE_EPOCH_WINDOW" };
  }
  const age = clockTime - publishTime;
  if (age > MAX_SAMPLE_AGE_SEC) {
    return { ok: false, voidMarket: false, reason: "STALE_SAMPLE" };
  }
  if (age < MIN_SAMPLE_AGE_SEC) {
    return { ok: false, voidMarket: false, reason: "FUTURE_PUBLISH_TIME" };
  }
  if (lastPublishTime !== null) {
    if (publishTime <= lastPublishTime) {
      return { ok: false, voidMarket: false, reason: "NON_INCREASING_PUBLISH_TIME" };
    }
    if (publishTime - lastPublishTime > MAX_GAP_SEC) {
      return { ok: true, voidMarket: true, reason: "MAX_GAP_EXCEEDED" };
    }
  }
  return { ok: true, voidMarket: false, reason: null };
}

/**
 * Compute signed integer return in ppm (1e-6), clamped to +/- 1,000,000 ppm:
 * r_k = clamp(trunc(((P_k - P_{k-1}) * 1,000,000) / P_{k-1}), -1_000_000, 1_000_000)
 */
export function computeReturnPpm(pPrev, pCurr) {
  if (pPrev <= 0n || pCurr <= 0n) {
    throw new Error("Prices must be strictly positive");
  }
  const raw = ((pCurr - pPrev) * PPM_SCALE) / pPrev;
  if (raw > MAX_RETURN_PPM) return MAX_RETURN_PPM;
  if (raw < MIN_RETURN_PPM) return MIN_RETURN_PPM;
  return raw;
}

/**
 * Compute Realized Variance (RV) in ppm^2:
 * RV = (sum of r_k^2) / N
 */
export function computeRealizedVariance(returnsPpm) {
  const n = BigInt(returnsPpm.length);
  if (n === 0n) {
    throw new Error("Cannot compute RV with 0 returns");
  }
  let sumSq = 0n;
  for (const r of returnsPpm) {
    sumSq += r * r;
  }
  return sumSq / n;
}

/**
 * Compute Strike K as MEAN of squared returns (in ppm^2) per SPEC v1.1.
 */
export function computeMeanSquaredReturn(returnsPpm) {
  return computeRealizedVariance(returnsPpm);
}

/**
 * Required collateral posted up front:
 * Long posts S, Short posts 3S.
 */
export function requiredCollateral(side, size) {
  if (size <= 0n) throw new Error("Size must be positive");
  if (side === "long") return size;
  if (side === "short") return 3n * size;
  throw new Error(`Unknown side: ${side}`);
}

/**
 * Payoff (multiply before dividing) per SPEC v1.1:
 * pnl_long = trunc(S * (clamp(RV, 0, 4K) - K) / K), range -S to +3S.
 * Long payout = S + pnl_long.
 * Short payout = 3S - pnl_long.
 */
export function computeLongPnl(size, rv, strikeK) {
  if (size <= 0n) throw new Error("Size must be positive");
  if (strikeK <= 0n) throw new Error("Strike K must be positive");
  const capC = 4n * strikeK;
  const clampedRv = rv > capC ? capC : rv < 0n ? 0n : rv;
  return (size * (clampedRv - strikeK)) / strikeK;
}

export function computePayout(side, size, rv, strikeK) {
  const pnlLong = computeLongPnl(size, rv, strikeK);
  if (side === "long") return size + pnlLong;
  if (side === "short") return 3n * size - pnlLong;
  throw new Error(`Unknown side: ${side}`);
}

/**
 * Settle an epoch given accepted prices (all same exponent) and positions.
 */
export function settleEpoch({
  prices,
  strikeK,
  nMin = DEFAULT_N_MIN,
  voidedByGap = false,
  positions = [],
}) {
  const returnsPpm = [];
  for (let i = 1; i < prices.length; i++) {
    returnsPpm.push(computeReturnPpm(prices[i - 1], prices[i]));
  }
  const n = BigInt(returnsPpm.length);

  if (voidedByGap || n < nMin) {
    return {
      voided: true,
      n,
      rv: null,
      settledPositions: positions.map((pos) => {
        const collateral = requiredCollateral(pos.side, pos.size);
        return {
          ...pos,
          collateral,
          pnl: 0n,
          payout: collateral,
        };
      }),
    };
  }

  const rv = computeRealizedVariance(returnsPpm);
  return {
    voided: false,
    n,
    rv,
    settledPositions: positions.map((pos) => {
      const collateral = requiredCollateral(pos.side, pos.size);
      const payout = computePayout(pos.side, pos.size, rv, strikeK);
      return {
        ...pos,
        collateral,
        pnl: payout - collateral,
        payout,
      };
    }),
  };
}

/**
 * Vault solvency check per SPEC v1.1 (#13):
 * Pool balance (seed + all user collateral) must cover worst payout at both extremes f = -1 and f = 3:
 * - At f = -1: total payout = 4 * total_short_S
 * - At f = 3:  total payout = 4 * total_long_S
 * Also enforces per-user max position size (0.1 SOL default).
 */
export function checkVaultSolvency({
  vaultSeedLamports,
  openUserLongSize = 0n,
  openUserShortSize = 0n,
  newSide,
  newSize,
  maxPositionSize = MAX_POSITION_SIZE_LAMPORTS,
}) {
  if (newSize <= 0n) {
    return { accepted: false, reason: "NON_POSITIVE_SIZE" };
  }
  if (newSize > maxPositionSize) {
    return { accepted: false, reason: "EXCEEDS_MAX_POSITION_SIZE" };
  }
  const nextLong = newSide === "long" ? openUserLongSize + newSize : openUserLongSize;
  const nextShort = newSide === "short" ? openUserShortSize + newSize : openUserShortSize;
  const poolBalance = vaultSeedLamports + nextLong + 3n * nextShort;
  const worstAtMinus1 = 4n * nextShort;
  const worstAtPlus3 = 4n * nextLong;

  const ok = poolBalance >= worstAtMinus1 && poolBalance >= worstAtPlus3;
  return {
    accepted: ok,
    reason: ok ? null : "EXCEEDS_VAULT_SOLVENCY",
    poolBalance,
    worstAtMinus1,
    worstAtPlus3,
  };
}
