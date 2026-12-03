/**
 * Varry (VarPerp) Reference Math Implementation (BigInt)
 * Matches the LOCKED DESIGN in SPEC.md.
 */

export const PPM_SCALE = 1_000_000n;
export const MAX_SAMPLE_AGE_SEC = 45n;
export const DEFAULT_N_MIN = 12n;

export const U128_MAX = (1n << 128n) - 1n;
export const I128_MAX = (1n << 127n) - 1n;
export const I128_MIN = -(1n << 127n);

/**
 * Validate a price sample against the locked acceptance rules.
 * (a) feed account has the expected owner
 * (b) publish_time is strictly greater than last accepted sample's publish_time
 * (c) age is at most 45 seconds at the time of posting
 * (d) lands inside the epoch window
 */
export function validateSample({
  feedOwner,
  expectedOwner,
  publishTime,
  lastPublishTime,
  postingTime,
  epochStart,
  epochEnd,
  price,
  exponent,
  expectedExponent,
}) {
  if (feedOwner !== expectedOwner) {
    return { ok: false, reason: "WRONG_OWNER" };
  }
  if (typeof price !== "bigint" || price <= 0n) {
    return { ok: false, reason: "INVALID_PRICE" };
  }
  if (exponent !== expectedExponent) {
    return { ok: false, reason: "EXPONENT_MISMATCH" };
  }
  if (lastPublishTime !== null && publishTime <= lastPublishTime) {
    return { ok: false, reason: "NON_INCREASING_PUBLISH_TIME" };
  }
  if (postingTime < publishTime) {
    return { ok: false, reason: "FUTURE_PUBLISH_TIME" };
  }
  if (postingTime - publishTime > MAX_SAMPLE_AGE_SEC) {
    return { ok: false, reason: "STALE_SAMPLE" };
  }
  if (postingTime < epochStart || postingTime > epochEnd) {
    return { ok: false, reason: "OUTSIDE_EPOCH_WINDOW" };
  }
  return { ok: true, reason: null };
}

/**
 * Compute signed integer return in ppm (1e-6):
 * r_k = trunc(((P_k - P_{k-1}) * 1,000,000) / P_{k-1})
 * BigInt division in JS truncates toward zero.
 */
export function computeReturnPpm(pPrev, pCurr) {
  if (pPrev <= 0n || pCurr <= 0n) {
    throw new Error("Prices must be strictly positive");
  }
  return ((pCurr - pPrev) * PPM_SCALE) / pPrev;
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
 * Compute Strike K as median of squared returns (in ppm^2).
 */
export function computeMedianSquaredReturn(returnsPpm) {
  if (returnsPpm.length === 0) {
    throw new Error("Cannot compute median of empty returns");
  }
  const sortedSq = returnsPpm
    .map((r) => r * r)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sortedSq.length / 2);
  if (sortedSq.length % 2 === 1) {
    return sortedSq[mid];
  }
  return (sortedSq[mid - 1] + sortedSq[mid]) / 2n;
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
 * Payoff per unit of size S:
 * Long receives S * clamp((RV - K) / K, -1, 3)
 * Short is the exact opposite (zero-sum).
 * Computed in integer arithmetic as trunc((S * (clamp(RV, 0, 4K) - K)) / K).
 */
export function computePayoff(side, size, rv, strikeK) {
  if (size <= 0n) throw new Error("Size must be positive");
  if (strikeK <= 0n) throw new Error("Strike K must be positive");
  const capC = 4n * strikeK;
  const clampedRv = rv > capC ? capC : rv < 0n ? 0n : rv;
  const longPayoff = (size * (clampedRv - strikeK)) / strikeK;
  if (side === "long") return longPayoff;
  if (side === "short") return -longPayoff;
  throw new Error(`Unknown side: ${side}`);
}

/**
 * Settle an epoch given accepted prices (all same exponent) and positions.
 * Void rule: if N < N_min at epoch end, market is void and everyone is refunded.
 */
export function settleEpoch({
  prices,
  strikeK,
  nMin = DEFAULT_N_MIN,
  positions = [],
}) {
  const returnsPpm = [];
  for (let i = 1; i < prices.length; i++) {
    returnsPpm.push(computeReturnPpm(prices[i - 1], prices[i]));
  }
  const n = BigInt(returnsPpm.length);

  if (n < nMin) {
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
      const pnl = computePayoff(pos.side, pos.size, rv, strikeK);
      return {
        ...pos,
        collateral,
        pnl,
        payout: collateral + pnl,
      };
    }),
  };
}

/**
 * Vault solvency check (conservative un-netted worst-case).
 * When a user opens Long(S), vault is Short(S) -> vault max loss = 3S.
 * When a user opens Short(S), vault is Long(S) -> vault max loss = S.
 * Enforces that vaultFreeBalance covers worst-case of all open positions.
 */
export function checkVaultSolvency({
  vaultFreeBalance,
  openUserLongSize = 0n,
  openUserShortSize = 0n,
  newSide,
  newSize,
}) {
  if (newSize <= 0n) {
    return { accepted: false, reason: "NON_POSITIVE_SIZE", maxAdditionalSize: 0n };
  }
  const existingWorstCase = 3n * openUserLongSize + openUserShortSize;
  if (vaultFreeBalance < existingWorstCase) {
    return { accepted: false, reason: "VAULT_ALREADY_INSOLVENT", maxAdditionalSize: 0n };
  }
  const remainingCapacity = vaultFreeBalance - existingWorstCase;
  const maxAdditionalSize =
    newSide === "long" ? remainingCapacity / 3n : remainingCapacity;

  const addedWorstCase = newSide === "long" ? 3n * newSize : newSize;
  const accepted = addedWorstCase <= remainingCapacity;

  return {
    accepted,
    reason: accepted ? null : "EXCEEDS_VAULT_SOLVENCY_CAP",
    existingWorstCase,
    addedWorstCase,
    maxAdditionalSize,
  };
}
