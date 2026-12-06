import { NextRequest, NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  PYTH_FEED,
  buildPostSampleIx,
  buildSettleIx,
  fetchMarket,
  getChainTime,
  getServerContext,
  getVaultPda,
  plainError,
  sendAdminInstructions,
  withRetry429,
} from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const marketPdaStr = String(body?.marketPda || "").trim();
    if (!marketPdaStr) {
      return NextResponse.json({ error: "Missing marketPda" }, { status: 400 });
    }
    const marketPda = new web3.PublicKey(marketPdaStr);
    const { connection, admin } = getServerContext();
    const vaultPda = getVaultPda();

    const market = await fetchMarket(connection, marketPda);
    if (market.isDemo) {
      return NextResponse.json({ error: "Expected a REAL mode market." }, { status: 400 });
    }
    if (market.isSettled) {
      return NextResponse.json({ ok: true, skipped: true, reason: "Already settled", market });
    }

    const chainNow = await getChainTime(connection);
    const epochStart = market.epochStart;
    const epochEnd = market.epochEnd;
    const maxAgeSec = market.maxAgeSec;

    if (chainNow >= epochEnd + maxAgeSec) {
      const settleTx = await sendAdminInstructions(connection, admin, [
        buildSettleIx({ vaultPda, marketPda }),
      ]);
      const updated = await fetchMarket(connection, marketPda);
      return NextResponse.json({
        ok: true,
        settled: true,
        tx: settleTx,
        market: updated,
      });
    }

    const feedInfo = await withRetry429(() => connection.getAccountInfo(PYTH_FEED, "confirmed"));
    if (!feedInfo || feedInfo.data.length < 133) {
      return NextResponse.json({ error: "Could not read live Pyth feed account on devnet." }, { status: 502 });
    }
    const pubTime = Number(feedInfo.data.readBigInt64LE(93));
    const price = feedInfo.data.readBigInt64LE(73).toString();
    const lastPub = market.lastPublishTime;

    if (pubTime < epochStart || pubTime >= epochEnd) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: pubTime < epochStart ? "Waiting for round start" : "Pyth timestamp past round end",
        pythPubTime: pubTime,
        pythPrice: price,
        market,
      });
    }

    if (market.hasSample && pubTime <= lastPub) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Pyth publish_time unchanged",
        pythPubTime: pubTime,
        pythPrice: price,
        market,
      });
    }

    const tx = await sendAdminInstructions(connection, admin, [
      buildPostSampleIx({ marketPda, feedAccount: PYTH_FEED }),
    ]);

    const updated = await fetchMarket(connection, marketPda);
    return NextResponse.json({
      ok: true,
      tx,
      pythPubTime: pubTime,
      pythPrice: price,
      market: updated,
    });
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
