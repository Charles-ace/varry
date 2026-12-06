import { NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  DEMO_STRIKE_K,
  PROGRAM_ID,
  buildCreateMarketIx,
  fetchActiveDemoMarketCount,
  fetchMarket,
  getChainTime,
  getDemoFeedPda,
  getMarketPda,
  getServerContext,
  getVaultPda,
  plainError,
  sendAdminInstructions,
  withRetry429,
} from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ACTIVE_DEMO_MARKETS = 4;
const BUCKET_SEC = 140;

function busyResponse(activeDemoCount: number) {
  return NextResponse.json(
    {
      ok: false,
      busy: true,
      activeDemoCount,
      error: "The demo is busy, try again in a minute.",
    },
    { status: 503 }
  );
}

export async function POST() {
  try {
    const { connection, admin } = getServerContext();
    const vaultPda = getVaultPda();
    const demoFeedPda = getDemoFeedPda(admin.publicKey);
    const now = await getChainTime(connection);

    const onChainActive = await withRetry429(() => fetchActiveDemoMarketCount(connection, now));
    if (onChainActive >= MAX_ACTIVE_DEMO_MARKETS) {
      return busyResponse(onChainActive);
    }

    const bucket = Math.floor(now / BUCKET_SEC);
    const slotIds = [0, 1, 2, 3].map((s) => bucket * 10 + s);
    const slotPdas = slotIds.map((id) => getMarketPda(id));
    const slotInfos = await withRetry429(() => connection.getMultipleAccountsInfo(slotPdas, "confirmed"));

    const freeSlots = [0, 1, 2, 3].filter((s) => !slotInfos[s]);
    if (freeSlots.length === 0) {
      return busyResponse(MAX_ACTIVE_DEMO_MARKETS);
    }

    // Shuffle free slots so concurrent serverless instances spread across slots
    for (let i = freeSlots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [freeSlots[i], freeSlots[j]] = [freeSlots[j], freeSlots[i]];
    }

    for (const s of freeSlots) {
      const activeCheck = await withRetry429(() => fetchActiveDemoMarketCount(connection, now));
      if (activeCheck >= MAX_ACTIVE_DEMO_MARKETS) {
        return busyResponse(activeCheck);
      }

      const marketId = slotIds[s];
      const marketPda = slotPdas[s];
      const epochStart = now + 20;
      const epochEnd = epochStart + 90;

      const ix = buildCreateMarketIx({
        vaultPda,
        marketPda,
        admin: admin.publicKey,
        marketId,
        feedAccount: demoFeedPda,
        expectedOwner: PROGRAM_ID,
        expectedExponent: -8,
        epochStart,
        epochEnd,
        strikeK: DEMO_STRIKE_K,
        nMin: 6,
        isDemo: true,
        maxAgeSec: 12,
        maxGapSec: 25,
      });

      try {
        const cuIx = web3.ComputeBudgetProgram.setComputeUnitLimit({
          units: 200_000 + Math.floor(Math.random() * 5000),
        });
        const tx = await sendAdminInstructions(connection, admin, [cuIx, ix]);
        const market = await fetchMarket(connection, marketPda);
        return NextResponse.json({ ok: true, tx, market });
      } catch (err: any) {
        const msg = String(err?.message || err || "");
        if (msg.includes('"Custom":0') || msg.includes("already in use") || msg.includes("0x0")) {
          continue;
        }
        throw err;
      }
    }

    return busyResponse(MAX_ACTIVE_DEMO_MARKETS);
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
