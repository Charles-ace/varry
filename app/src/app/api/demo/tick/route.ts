import { NextRequest, NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  buildPostSampleIx,
  buildWriteDemoFeedIx,
  demoSeededPriceStep,
  fetchMarket,
  getChainTime,
  getDemoFeedPda,
  getServerContext,
  getVaultPda,
  plainError,
  sendAdminInstructions,
} from "@/lib/solana";

export const runtime = "nodejs";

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
    const demoFeedPda = getDemoFeedPda(admin.publicKey);

    const market = await fetchMarket(connection, marketPda);
    if (!market.isDemo) {
      return NextResponse.json({ error: "Not a demo market." }, { status: 400 });
    }
    if (market.isSettled) {
      return NextResponse.json({ ok: true, skipped: true, reason: "Already settled", market });
    }

    const chainNow = await getChainTime(connection);
    const epochStart = market.epochStart;
    const epochEnd = market.epochEnd;
    const lastPub = market.lastPublishTime;

    if (chainNow < epochStart) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Waiting for round start",
        secondsToStart: epochStart - chainNow,
        market,
      });
    }

    if (chainNow >= epochEnd) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Round window ended",
        market,
      });
    }

    if (market.hasSample && chainNow - lastPub < 4) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Minimum 4s between ticks",
        market,
      });
    }

    let publishTime = Math.min(chainNow, epochEnd - 1);
    if (market.hasSample && publishTime <= lastPub) {
      publishTime = lastPub + 1;
    }
    if (publishTime >= epochEnd) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Round window ended",
        market,
      });
    }

    const prevPrice = market.hasSample ? BigInt(market.lastPrice) : 6_800_000_000n;
    const nextPrice = market.hasSample
      ? demoSeededPriceStep(prevPrice, marketPdaStr, market.sampleCount)
      : prevPrice;

    const writeIx = buildWriteDemoFeedIx({
      vaultPda,
      demoFeedPda,
      admin: admin.publicKey,
      price: nextPrice,
      exponent: -8,
      publishTime,
      verificationLevel: 1,
    });
    const postIx = buildPostSampleIx({
      marketPda,
      feedAccount: demoFeedPda,
    });

    const tx = await sendAdminInstructions(connection, admin, [writeIx, postIx]);
    const updated = await fetchMarket(connection, marketPda);
    return NextResponse.json({ ok: true, tx, market: updated });
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
