import { NextRequest, NextResponse } from "next/server";
import * as web3 from "@solana/web3.js";
import { getServerContext, plainError, sendAdminInstructions, withRetry429 } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SIZE_LAMPORTS = 50_000_000; // 0.05 SOL UI cap
const DEFAULT_SIZE_LAMPORTS = 10_000_000; // 0.01 SOL default
const FEE_AND_RENT_BUFFER = 2_500_000; // ~0.001525 SOL Position rent + tx fees + small margin
const ADMIN_FLOOR_LAMPORTS = 500_000_000; // 0.5 SOL floor

const ipHits = new Map<string, number[]>();
const walletHits = new Map<string, number>();

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const pubkeyStr = String(body?.pubkey || "").trim();
    const side = body?.side === 1 ? 1 : 0;
    const rawSize = Number(body?.sizeLamports || DEFAULT_SIZE_LAMPORTS);
    const sizeLamports = Math.max(1_000_000, Math.min(MAX_SIZE_LAMPORTS, Math.floor(rawSize)));

    let dest: web3.PublicKey;
    try {
      dest = new web3.PublicKey(pubkeyStr);
    } catch {
      return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
    }

    const { connection, admin } = getServerContext();
    const adminBal = await withRetry429(() => connection.getBalance(admin.publicKey, "confirmed"));
    if (adminBal < ADMIN_FLOOR_LAMPORTS) {
      return NextResponse.json(
        {
          ok: false,
          lowFaucet: true,
          adminBalanceLamports: adminBal,
          error: "Practice faucet is low. Use faucet.solana.com to fund your practice wallet.",
        },
        { status: 503 }
      );
    }

    const collateral = side === 1 ? sizeLamports * 3 : sizeLamports;
    const needed = collateral + FEE_AND_RENT_BUFFER;
    const currentBal = await withRetry429(() => connection.getBalance(dest, "confirmed"));
    if (currentBal >= needed) {
      return NextResponse.json({
        ok: true,
        alreadyFunded: true,
        balanceLamports: currentBal,
        neededLamports: needed,
        message: "Practice wallet already has enough devnet SOL for this game.",
      });
    }

    const now = Date.now();
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const recentIp = (ipHits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recentIp.length >= 5) {
      return NextResponse.json(
        { error: "Rate limit: max 5 practice top-ups every 10 minutes per IP." },
        { status: 429 }
      );
    }

    const lastWallet = walletHits.get(pubkeyStr) || 0;
    if (now - lastWallet < 60 * 1000) {
      return NextResponse.json(
        { error: "This practice wallet was topped up recently. Wait 1 minute before topping up again." },
        { status: 429 }
      );
    }

    const topUp = needed - currentBal;
    const tx = await sendAdminInstructions(connection, admin, [
      web3.SystemProgram.transfer({
        fromPubkey: admin.publicKey,
        toPubkey: dest,
        lamports: topUp,
      }),
    ]);

    recentIp.push(now);
    ipHits.set(ip, recentIp);
    walletHits.set(pubkeyStr, now);

    const newBal = await withRetry429(() => connection.getBalance(dest, "confirmed"));
    return NextResponse.json({
      ok: true,
      tx,
      topUpLamports: topUp,
      balanceLamports: newBal,
      neededLamports: needed,
      message: `Sent ${(topUp / 1e9).toFixed(4)} devnet SOL for this game.`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: plainError(err) }, { status: 500 });
  }
}
