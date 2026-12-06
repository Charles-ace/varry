import { NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  PYTH_FEED,
  PYTH_OWNER,
  STRIKE_K,
  SerializedMarket,
  buildCreateMarketIx,
  buildSettleIx,
  fetchAllRealMarkets,
  fetchMarket,
  getChainTime,
  getMarketPda,
  getServerContext,
  getVaultPda,
  plainError,
  sendAdminInstructions,
  withRetry429,
} from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RealHealth =
  | "upcoming"
  | "running-healthy"
  | "running-at-risk"
  | "void-bound"
  | "settled"
  | "void";

const ADMIN_FLOOR_LAMPORTS = 500_000_000;
const REAL_CREATE_COOLDOWN_SEC = 12 * 60;

const REAL_EPOCH_1_EVIDENCE = {
  marketPda: "7T4myCMTaZg6kBj98nZDw3ts7DqWEcgUbuyXhP28qL3r",
  marketId: "1796379995",
  sampleCount: 19,
  rv: "1536400",
  strikeK: "956243",
  longPayoutLamports: "16067045",
  shortPayoutLamports: "23932955",
  settleTx: "3acrwhFNkxXwyKqtB7j255grQfjryncSh68wPpw7M2mA2nHFfAvqxrmPfv5yVRjbso14vqpvb4xPuYfySzCpop6",
  claimLongTx: "4Fp6BncxxiXgV3GGXpUXS2j6TQXhE56LDcnDTGfsjN5rX2HyJmd6ZxDbUjz1kH4zFSsCvqUtu3vHgp9Yox16KW5f",
  claimShortTx: "5adMygXiwxEQKHyXxZrQeYechRz2xi1dUc9UTJ1LyCA2u4MB6yqtRBULYSGngyHshwaBf9d6EBqDb8KvdVZgdqYw",
};

let cachedQuote: { priceUsd: number; ts: number } | null = null;
async function getMarketSolUsd(): Promise<number | null> {
  if (cachedQuote && Date.now() - cachedQuote.ts < 60_000) return cachedQuote.priceUsd;
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", {
      cache: "no-store",
    });
    if (!res.ok) return cachedQuote?.priceUsd ?? null;
    const j = await res.json();
    const p = Number(j?.solana?.usd);
    if (Number.isFinite(p) && p > 0) {
      cachedQuote = { priceUsd: p, ts: Date.now() };
      return p;
    }
  } catch {}
  return cachedQuote?.priceUsd ?? null;
}

function classifyRealHealth(m: SerializedMarket, now: number): { health: RealHealth; reason: string } {
  if (m.isSettled) {
    return m.isVoid
      ? { health: "void", reason: "Settled as VOID — everyone refunded." }
      : { health: "settled", reason: "Settled cleanly on-chain." };
  }
  if (now < m.epochStart) {
    return { health: "upcoming", reason: "Join window open before epoch start." };
  }

  // Check void-bound conditions
  if (m.isVoid) {
    return { health: "void-bound", reason: "A sample gap exceeded 45s on-chain." };
  }
  if (!m.hasSample && now > m.epochStart + m.maxGapSec) {
    return { health: "void-bound", reason: "First sample missed the 45s start deadline." };
  }
  if (m.hasSample && m.firstPublishTime > m.epochStart + m.maxGapSec) {
    return { health: "void-bound", reason: "First sample arrived after the 45s start deadline." };
  }
  if (m.hasSample && now - m.lastPublishTime > m.maxGapSec) {
    return { health: "void-bound", reason: "More than 45s elapsed since the last sample." };
  }
  if (now >= m.epochEnd) {
    if (m.returnsCount < m.nMin) {
      return { health: "void-bound", reason: `Ended with ${m.returnsCount}/${m.nMin} returns.` };
    }
    if (m.lastPublishTime < m.epochEnd - m.maxGapSec) {
      return { health: "void-bound", reason: "Last sample was more than 45s before epoch end." };
    }
    return { health: "running-healthy", reason: "In grace window awaiting settlement." };
  }

  // Still inside [epochStart, epochEnd) and not void-bound yet
  const remainingSec = m.epochEnd - now;
  const neededReturns = Math.max(0, m.nMin - m.returnsCount);
  const minSamplesNeeded = m.hasSample ? neededReturns : neededReturns + 1;
  if (minSamplesNeeded * 20 > remainingSec) {
    return {
      health: "running-at-risk",
      reason: `Only ${remainingSec}s left to collect ${minSamplesNeeded} more sample(s).`,
    };
  }
  if (m.hasSample && now - m.lastPublishTime > 30) {
    return { health: "running-at-risk", reason: "Over 30s since last sample (45s limit)." };
  }
  if (!m.hasSample && now - m.epochStart > 25) {
    return { health: "running-at-risk", reason: "Waiting for first Pyth sample (45s limit)." };
  }

  return { health: "running-healthy", reason: "Samples arriving within coverage limits." };
}

let statusCache: { data: any; ts: number } | null = null;
const STATUS_CACHE_TTL_MS = 10_000;

export async function GET() {
  try {
    if (statusCache && Date.now() - statusCache.ts < STATUS_CACHE_TTL_MS) {
      return NextResponse.json(statusCache.data);
    }
    const { connection, admin } = getServerContext();
    const vaultPda = getVaultPda();
    const [now, adminBal, markets, feedInfo, marketPriceUsd] = await Promise.all([
      getChainTime(connection),
      withRetry429(() => connection.getBalance(admin.publicKey, "confirmed")),
      withRetry429(() => fetchAllRealMarkets(connection)),
      withRetry429(() => connection.getAccountInfo(PYTH_FEED, "confirmed")).catch(() => null),
      getMarketSolUsd(),
    ]);

    let pythPriceUsd: number | null = null;
    if (feedInfo && feedInfo.data.length >= 133) {
      const p = Number(feedInfo.data.readBigInt64LE(73));
      const exp = feedInfo.data.readInt32LE(89);
      pythPriceUsd = p * Math.pow(10, exp);
    }
    const priceDiffPct =
      pythPriceUsd && marketPriceUsd
        ? Math.abs((pythPriceUsd - marketPriceUsd) / marketPriceUsd) * 100
        : null;
    const priceDiffersFromMarket = priceDiffPct !== null ? priceDiffPct > 3 : true;

    // Auto-settle expired real markets
    for (const m of markets) {
      if (!m.isSettled && now >= m.epochEnd + m.maxAgeSec) {
        try {
          await sendAdminInstructions(connection, admin, [
            buildSettleIx({ vaultPda, marketPda: new web3.PublicKey(m.marketPda) }),
          ]);
          const refreshed = await fetchMarket(connection, new web3.PublicKey(m.marketPda));
          Object.assign(m, refreshed);
        } catch {}
      }
    }

    const withHealth = markets.map((m) => ({
      ...m,
      ...classifyRealHealth(m, now),
    }));

    const activeHealthyOrJoinable = withHealth.find(
      (m) => !m.isSettled && (m.health === "upcoming" || m.health === "running-healthy" || m.health === "running-at-risk")
    );
    const activeAny = withHealth.find((m) => !m.isSettled && now < m.epochEnd + m.maxAgeSec) || null;

    let current = activeHealthyOrJoinable || activeAny;
    let createTx: string | null = null;
    let createBlockedReason: string | null = null;

    // Adaptive max_gap_sec from most recent settled non-void real market
    let measuredCadenceSec: number | null = null;
    let computedMaxGapSec = 45;
    const latestSettled = withHealth.find(
      (m) => m.isSettled && !m.isVoid && m.sampleCount > 1 && m.lastPublishTime > m.firstPublishTime
    );
    if (latestSettled) {
      const est = (latestSettled.lastPublishTime - latestSettled.firstPublishTime) / (latestSettled.sampleCount - 1);
      if (Number.isFinite(est) && est > 0 && est <= 120) {
        measuredCadenceSec = Number(est.toFixed(2));
        computedMaxGapSec = Math.max(25, Math.min(45, Math.round(1.6 * est)));
      }
    }

    // If no active healthy/upcoming epoch (e.g. none or only void-bound), create a fresh upcoming one (max 1 per 12 min)
    if (!activeHealthyOrJoinable) {
      const latestCreatedApprox = withHealth.length > 0 ? withHealth[0].epochStart - 90 : 0;
      const elapsedSinceLastCreate = now - latestCreatedApprox;
      if (withHealth.length === 0 || elapsedSinceLastCreate >= REAL_CREATE_COOLDOWN_SEC) {
        const marketId = Math.floor(Date.now() / 1000);
        const marketPda = getMarketPda(marketId);
        const epochStart = now + 90;
        const epochEnd = epochStart + 600;

        const ix = buildCreateMarketIx({
          vaultPda,
          marketPda,
          admin: admin.publicKey,
          marketId,
          feedAccount: PYTH_FEED,
          expectedOwner: PYTH_OWNER,
          expectedExponent: -8,
          epochStart,
          epochEnd,
          strikeK: STRIKE_K,
          nMin: 12,
          isDemo: false,
          maxAgeSec: 45,
          maxGapSec: computedMaxGapSec,
        });

        createTx = await sendAdminInstructions(connection, admin, [ix]);
        const created = await fetchMarket(connection, marketPda);
        current = { ...created, ...classifyRealHealth(created, now) };
      } else {
        const waitSec = REAL_CREATE_COOLDOWN_SEC - elapsedSinceLastCreate;
        createBlockedReason = `Next fresh epoch can start in ${Math.ceil(waitSec / 60)}m (12m creation limit).`;
      }
    }

    const past = withHealth.filter((m) => m.isSettled).slice(0, 6);

    const payload = {
      ok: true,
      chainNow: now,
      faucetLow: adminBal < ADMIN_FLOOR_LAMPORTS,
      adminBalanceLamports: adminBal,
      pythPriceUsd,
      marketPriceUsd,
      priceDiffPct,
      priceDiffersFromMarket,
      createTx,
      createBlockedReason,
      measuredCadenceSec,
      computedMaxGapSec,
      current,
      past,
      evidenceEpoch1: REAL_EPOCH_1_EVIDENCE,
    };
    statusCache = { data: payload, ts: Date.now() };
    return NextResponse.json(payload);
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
