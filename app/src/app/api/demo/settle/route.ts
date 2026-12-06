import { NextRequest, NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  buildSettleIx,
  fetchMarket,
  getChainTime,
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

    const before = await fetchMarket(connection, marketPda);
    if (before.isSettled) {
      return NextResponse.json({ ok: true, alreadySettled: true, market: before });
    }

    const chainNow = await getChainTime(connection);
    const readyAt = before.epochEnd + before.maxAgeSec;
    if (chainNow < readyAt) {
      const waitMs = Math.min(7000, (readyAt - chainNow + 1) * 1000);
      await new Promise((r) => setTimeout(r, waitMs));
    }

    try {
      const ix = buildSettleIx({ vaultPda, marketPda });
      const tx = await sendAdminInstructions(connection, admin, [ix]);
      const updated = await fetchMarket(connection, marketPda);
      return NextResponse.json({ ok: true, tx, market: updated });
    } catch (settleErr: any) {
      const after = await fetchMarket(connection, marketPda).catch(() => null);
      if (after?.isSettled) {
        return NextResponse.json({ ok: true, alreadySettled: true, market: after });
      }
      throw settleErr;
    }
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
