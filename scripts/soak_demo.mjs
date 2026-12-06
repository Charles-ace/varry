import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const web3 = require("../app/node_modules/@solana/web3.js");

const BASE = "https://varry.vercel.app";
const RPC = `${BASE}/api/rpc`;
const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const DISC_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49]);
const DISC_CLAIM = Buffer.from([62, 198, 214, 193, 213, 159, 108, 210]);

const SIZE_LAMPORTS = 5_000_000n; // 0.005 SOL (Long posts 0.005, Short posts 0.015)

async function rpcRetry(fn, retries = 4) {
  let delay = 600;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= retries) throw e;
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
}

async function confirmByPolling(connection, sig) {
  for (let i = 0; i < 40; i++) {
    const st = await rpcRetry(() => connection.getSignatureStatuses([sig], { searchTransactionHistory: true }));
    const v = st?.value?.[0];
    if (v?.err) throw new Error(`Tx ${sig} failed: ${JSON.stringify(v.err)}`);
    if (v?.confirmationStatus === "confirmed" || v?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Tx ${sig} timed out`);
}

function buildOpenPositionIx(marketPda, userPubkey, side, sizeLamports) {
  const vaultPda = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
  const posPda = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), userPubkey.toBuffer()],
    PROGRAM_ID
  )[0];
  const data = Buffer.alloc(17);
  DISC_OPEN_POSITION.copy(data, 0);
  data.writeUInt8(side, 8);
  data.writeBigUInt64LE(sizeLamports, 9);
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: posPda, isSigner: false, isWritable: true },
      { pubkey: userPubkey, isSigner: true, isWritable: true },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

function buildClaimIx(marketPda, userPubkey) {
  const posPda = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), userPubkey.toBuffer()],
    PROGRAM_ID
  )[0];
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: posPda, isSigner: false, isWritable: true },
      { pubkey: userPubkey, isSigner: true, isWritable: true },
    ],
    data: DISC_CLAIM,
  });
}

function expectedPayout(side, size, rv, k, isVoid) {
  if (isVoid) return side === 0 ? size : size * 3n;
  const cap = 4n * k;
  const clamped = rv > cap ? cap : rv;
  const diff = BigInt(clamped) - BigInt(k);
  const pnlLong = (size * diff) / k; // BigInt truncates toward zero
  return side === 0 ? size + pnlLong : size * 3n - pnlLong;
}

async function fetchJsonRetry(url, init, retries = 6) {
  let delay = 4000;
  for (let i = 0; ; i++) {
    const r = await fetch(url, init);
    const d = await r.json();
    if (d.ok) return d;
    console.warn(`Retry ${i + 1} for ${url}:`, d);
    if (i >= retries) throw new Error(`${url} failed: ${JSON.stringify(d)}`);
    await new Promise((res) => setTimeout(res, delay));
    delay = Math.min(20000, Math.round(delay * 1.5));
  }
}

async function runSingleGame(connection, gameIdx, keypair, side) {
  const tStart = Date.now();
  const cData = await fetchJsonRetry(`${BASE}/api/demo/create`, { method: "POST" });
  let market = cData.market;
  const marketPda = new web3.PublicKey(market.marketPda);

  // Join before epochStart
  const { blockhash, lastValidBlockHeight } = await rpcRetry(() => connection.getLatestBlockhash("confirmed"));
  const joinTx = new web3.Transaction({ feePayer: keypair.publicKey, blockhash, lastValidBlockHeight }).add(
    buildOpenPositionIx(marketPda, keypair.publicKey, side, SIZE_LAMPORTS)
  );
  joinTx.sign(keypair);
  const joinSig = await rpcRetry(() => connection.sendRawTransaction(joinTx.serialize()));
  await confirmByPolling(connection, joinSig);

  // Wait until epochStart, then crank ticks every 5.5s until epochEnd
  const waitMs = Math.max(0, (market.epochStart - Math.floor(Date.now() / 1000)) * 1000 + 1000);
  await new Promise((r) => setTimeout(r, waitMs));

  while (Math.floor(Date.now() / 1000) < market.epochEnd) {
    try {
      const tRes = await fetch(`${BASE}/api/demo/tick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ marketPda: market.marketPda }),
      });
      const tData = await tRes.json();
      if (tData.market) market = tData.market;
    } catch {}
    await new Promise((r) => setTimeout(r, 5500));
  }

  // Wait for grace period (epochEnd + maxAgeSec + 2s)
  const graceWait = Math.max(0, (market.epochEnd + market.maxAgeSec - Math.floor(Date.now() / 1000) + 2) * 1000);
  await new Promise((r) => setTimeout(r, graceWait));

  const sData = await fetchJsonRetry(`${BASE}/api/demo/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marketPda: market.marketPda }),
  });
  market = sData.market;

  const balBeforeClaim = await rpcRetry(() => connection.getBalance(keypair.publicKey, "confirmed"));
  const bh2 = await rpcRetry(() => connection.getLatestBlockhash("confirmed"));
  const claimTx = new web3.Transaction({
    feePayer: keypair.publicKey,
    blockhash: bh2.blockhash,
    lastValidBlockHeight: bh2.lastValidBlockHeight,
  }).add(buildClaimIx(marketPda, keypair.publicKey));
  claimTx.sign(keypair);
  const claimSig = await rpcRetry(() => connection.sendRawTransaction(claimTx.serialize()));
  await confirmByPolling(connection, claimSig);

  const balAfterClaim = await rpcRetry(() => connection.getBalance(keypair.publicKey, "confirmed"));
  const actualDelta = BigInt(balAfterClaim - balBeforeClaim); // includes -5000 fee
  const exp = expectedPayout(side, SIZE_LAMPORTS, BigInt(market.rv), BigInt(market.strikeK), market.isVoid);
  const reconciled = actualDelta + 5000n === exp;
  const elapsedSec = Number(((Date.now() - tStart) / 1000).toFixed(1));

  const rv = BigInt(market.rv);
  const k = BigInt(market.strikeK);
  const winner = market.isVoid ? "VOID" : rv > k ? "Long Wild" : "Short Wild";

  return {
    game: gameIdx,
    side: side === 0 ? "Long Wild" : "Short Wild",
    marketPda: market.marketPda,
    samples: market.sampleCount,
    returns: market.returnsCount,
    rv: market.rv,
    strikeK: market.strikeK,
    winner,
    isVoid: market.isVoid,
    expectedPayoutLamports: exp.toString(),
    actualClaimDeltaLamports: (actualDelta + 5000n).toString(),
    reconciled,
    elapsedSec,
    settleTx: sData.tx || "(already settled)",
    claimTx,
  };
}

async function main() {
  const connection = new web3.Connection(RPC, "confirmed");
  const kpA = web3.Keypair.generate();
  const kpB = web3.Keypair.generate();

  // Drip both keypairs with Short 0.05 SOL max (0.0522? Wait: 3*0.015 + 0.0022 = 0.0472 SOL covers 3 concurrent 0.005 SOL Shorts!)
  for (const [label, kp] of [["kpA", kpA], ["kpB", kpB]]) {
    const d = await fetchJsonRetry(`${BASE}/api/drip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pubkey: kp.publicKey.toBase58(), side: 1, sizeLamports: 15_000_000 }),
    });
    console.log(`Funded ${label}: ${kp.publicKey.toBase58()} (${d.topUpLamports} lamports)`);
    await new Promise((r) => setTimeout(r, 1500));
  }

  // Run 15 games in 5 batches of 3 concurrent games (stays well within Helius 1 tx/s via spacedSend)
  const results = [];
  for (let batch = 0; batch < 5; batch++) {
    const promises = [];
    for (let j = 0; j < 3; j++) {
      const idx = batch * 3 + j + 1;
      const kp = idx % 2 === 1 ? kpA : kpB;
      const side = idx % 2 === 1 ? 0 : 1; // alternate Long Wild / Short Wild
      promises.push(runSingleGame(connection, idx, kp, side));
    }
    const batchRes = await Promise.all(promises);
    for (const r of batchRes) {
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }

  const voids = results.filter((r) => r.isVoid).length;
  const nonVoid = results.filter((r) => !r.isVoid);
  const longWins = nonVoid.filter((r) => r.winner === "Long Wild").length;
  const sortedElapsed = [...results.map((r) => r.elapsedSec)].sort((a, b) => a - b);
  const medianSec = sortedElapsed[Math.floor(sortedElapsed.length / 2)];
  const allReconciled = results.every((r) => r.reconciled);

  const summary = {
    totalGames: results.length,
    voids,
    nonVoidCount: nonVoid.length,
    longWins,
    longWinRatePct: nonVoid.length ? ((longWins / nonVoid.length) * 100).toFixed(1) : "0.0",
    allReconciled,
    medianElapsedSec: medianSec,
  };
  console.log("SOAK_SUMMARY:", JSON.stringify(summary, null, 2));

  const md = `# 15-Game Demo Soak Test Results

- **Total Games:** ${results.length}
- **Voids:** ${voids}
- **Long Wild Win Rate:** ${longWins} / ${nonVoid.length} (${summary.longWinRatePct}%)
- **All Payouts Reconciled:** ${allReconciled}
- **Median Game Duration (create -> claim):** ${medianSec}s

| # | Side | Samples (N) | RV | K | Winner | Void | Reconciled | Duration | Market |
|---|---|---|---|---|---|---|---|---|---|
${results
  .map(
    (r) =>
      `| ${r.game} | ${r.side} | ${r.samples} (${r.returns}) | ${r.rv} | ${r.strikeK} | ${r.winner} | ${r.isVoid} | ${r.reconciled} | ${r.elapsedSec}s | [Explorer](https://explorer.solana.com/address/${r.marketPda}?cluster=devnet) |`
  )
  .join("\n")}
`;
  fs.writeFileSync(path.resolve("evidence/soak_results.md"), md, "utf8");
  console.log("Wrote evidence/soak_results.md");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
