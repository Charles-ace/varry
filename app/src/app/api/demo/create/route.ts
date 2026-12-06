import { NextResponse } from "next/server";
import {
  DEMO_STRIKE_K,
  PROGRAM_ID,
  buildCreateMarketIx,
  fetchMarket,
  getChainTime,
  getDemoFeedPda,
  getMarketPda,
  getServerContext,
  getVaultPda,
  plainError,
  sendAdminInstructions,
} from "@/lib/solana";

export const runtime = "nodejs";

export async function POST() {
  try {
    const { connection, admin } = getServerContext();
    const vaultPda = getVaultPda();
    const demoFeedPda = getDemoFeedPda(admin.publicKey);
    const now = await getChainTime(connection);
    const marketId = Math.floor(Date.now() / 1000) * 1000 + Math.floor(Math.random() * 1000);
    const marketPda = getMarketPda(marketId);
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
      nMin: 8,
      isDemo: true,
      maxAgeSec: 12,
      maxGapSec: 25,
    });

    const tx = await sendAdminInstructions(connection, admin, [ix]);
    const market = await fetchMarket(connection, marketPda);
    return NextResponse.json({ ok: true, tx, market });
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
