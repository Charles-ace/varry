import { NextRequest, NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import {
  decodeMarket,
  fetchPositionsByOwner,
  getChainTime,
  getServerContext,
  plainError,
  withRetry429,
} from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ownerStr = req.nextUrl.searchParams.get("owner")?.trim() || "";
    let owner: web3.PublicKey;
    try {
      owner = new web3.PublicKey(ownerStr);
    } catch {
      return NextResponse.json({ error: "Invalid owner address." }, { status: 400 });
    }

    const { connection } = getServerContext();
    const [now, positions] = await Promise.all([
      getChainTime(connection),
      withRetry429(() => fetchPositionsByOwner(connection, owner)),
    ]);

    if (positions.length === 0) {
      return NextResponse.json({ ok: true, chainNow: now, games: [] });
    }

    const marketPubkeys = positions.map((p) => new web3.PublicKey(p.marketPda));
    const marketInfos = await withRetry429(() => connection.getMultipleAccountsInfo(marketPubkeys, "confirmed"));

    const games = positions
      .map((pos, idx) => {
        const info = marketInfos[idx];
        if (!info || info.data.length < 261) return null;
        const market = decodeMarket(marketPubkeys[idx], Buffer.from(info.data));
        let status: "upcoming" | "running" | "settled" | "void" = "running";
        if (market.isSettled) {
          status = market.isVoid ? "void" : "settled";
        } else if (now < market.epochStart) {
          status = "upcoming";
        }
        return {
          ...pos,
          status,
          market,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.market.epochStart - a.market.epochStart);

    return NextResponse.json({ ok: true, chainNow: now, games });
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
