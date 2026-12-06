import { NextRequest, NextResponse } from "next/server";
import { getRpcUrl, spacedSend, withRetry429 } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_METHODS = new Set([
  "getBalance",
  "getAccountInfo",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "sendTransaction",
  "simulateTransaction",
  "getTransaction",
  "getSignaturesForAddress",
  "getSlot",
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const method = String(body?.method || "");
    if (!ALLOWED_METHODS.has(method)) {
      return NextResponse.json({ error: `RPC method not allowed: ${method}` }, { status: 403 });
    }

    const rpcUrl = getRpcUrl();
    const callRpc = async () => {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 429) {
        throw new Error("429 Too Many Requests");
      }
      const data = await res.json();
      if (data?.error?.code === 429) {
        throw new Error("429 Too Many Requests");
      }
      return data;
    };

    const result = method === "sendTransaction" ? await spacedSend(callRpc) : await withRetry429(callRpc);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "RPC proxy error" }, { status: 502 });
  }
}
