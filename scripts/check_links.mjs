import fs from "node:fs";

const RPC = "https://varry.vercel.app/api/rpc";

function extractUrls(text) {
  const matches = text.match(/https?:\/\/[^\s"'<>`)\]]+/g) || [];
  return [...new Set(matches.map((u) => u.replace(/[.,;]+$/, "")))];
}

async function checkWeb(url) {
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow" });
    return { url, type: "web", status: res.status, ok: res.ok };
  } catch (e) {
    return { url, type: "web", status: 0, ok: false, error: e.message };
  }
}

async function checkTxBatch(sigs) {
  const out = {};
  for (let i = 0; i < sigs.length; i += 20) {
    const chunk = sigs.slice(i, i + 20);
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getSignatureStatuses",
        params: [chunk, { searchTransactionHistory: true }],
      }),
    });
    const j = await res.json();
    const vals = j?.result?.value || [];
    chunk.forEach((sig, idx) => {
      out[sig] = vals[idx] || null;
    });
  }
  return out;
}

async function main() {
  const readme = fs.readFileSync("README.md", "utf8");
  const evidenceSrc = fs.readFileSync("app/src/app/evidence/page.tsx", "utf8");
  const homeHtml = await (await fetch("https://varry.vercel.app/")).text();
  const evidenceHtml = await (await fetch("https://varry.vercel.app/evidence")).text();

  const allUrls = [
    ...new Set([
      ...extractUrls(readme),
      ...extractUrls(evidenceSrc),
      ...extractUrls(homeHtml),
      ...extractUrls(evidenceHtml),
    ]),
  ].filter((u) => !u.includes("nextjs.org") && !u.includes("w3.org"));

  const txUrls = allUrls.filter((u) => u.includes("explorer.solana.com/tx/"));
  const webUrls = allUrls.filter((u) => !u.includes("explorer.solana.com/"));

  const sigs = txUrls.map((u) => u.split("/tx/")[1].split("?")[0]);
  const statuses = await checkTxBatch(sigs);

  const webResults = [];
  for (const u of webUrls) {
    webResults.push(await checkWeb(u));
  }

  const txResults = txUrls.map((u, i) => {
    const sig = sigs[i];
    const st = statuses[sig];
    const ok = Boolean(st && st.err === null && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized"));
    return { sig: sig.slice(0, 12) + "...", status: st?.confirmationStatus || "NOT_FOUND", err: st?.err ?? null, ok };
  });

  console.log("WEB_LINKS:", JSON.stringify(webResults, null, 2));
  console.log("TX_LINKS:", JSON.stringify(txResults, null, 2));
  const failures = [...webResults.filter((w) => !w.ok), ...txResults.filter((t) => !t.ok)];
  console.log("FAILURES:", failures.length, JSON.stringify(failures));
  if (failures.length > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
