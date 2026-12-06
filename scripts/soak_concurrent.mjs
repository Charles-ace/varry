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
const SIZE_LAMPORTS = 2_000_000n; // 0.002 SOL so initial drip easily covers 2 consecutive rounds even after max loss

async function rpcRetry(fn, retries = 5) {
  let delay = 500;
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

async function fetchJsonRetry(url, init, retries = 5) {
  let delay = 2000;
  for (let i = 0; ; i++) {
    const r = await fetch(url, init);
    const d = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    if (d.ok) return { status: r.status, data: d };
    if (i >= retries) throw new Error(`${url} failed: ${JSON.stringify(d)}`);
    await new Promise((res) => setTimeout(res, delay));
    delay = Math.min(15000, Math.round(delay * 1.5));
  }
}

async function confirmByPolling(connection, sig) {
  for (let i = 0; i < 45; i++) {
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
  const pnlLong = (size * diff) / k;
  return side === 0 ? size + pnlLong : size * 3n - pnlLong;
}

async function runGame(connection, gameIdx, keypair, side) {
  const tStart = Date.now();
  let err429Count = 0;

  let market;
  let marketPda;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: cData } = await fetchJsonRetry(`${BASE}/api/demo/create`, { method: "POST" });
    market = cData.market;
    marketPda = new web3.PublicKey(market.marketPda);

    const bh = await rpcRetry(() => connection.getLatestBlockhash("confirmed"));
    const joinTx = new web3.Transaction({
      feePayer: keypair.publicKey,
      blockhash: bh.blockhash,
      lastValidBlockHeight: bh.lastValidBlockHeight,
    }).add(buildOpenPositionIx(marketPda, keypair.publicKey, side, SIZE_LAMPORTS));
    joinTx.sign(keypair);
    try {
      const joinSig = await rpcRetry(() => connection.sendRawTransaction(joinTx.serialize()));
      await confirmByPolling(connection, joinSig);
      break;
    } catch (e) {
      if (attempt === 0 && String(e?.message || e).includes("0x1775")) continue;
      throw e;
    }
  }

  const waitMs = Math.max(0, (market.epochStart - Math.floor(Date.now() / 1000)) * 1000 + 1000);
  await new Promise((r) => setTimeout(r, waitMs));

  while (Math.floor(Date.now() / 1000) < market.epochEnd) {
    try {
      const r = await fetch(`${BASE}/api/demo/tick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ marketPda: market.marketPda }),
      });
      if (r.status === 429) err429Count++;
      const td = await r.json();
      if (td.market) market = td.market;
    } catch {}
    await new Promise((r) => setTimeout(r, 5500));
  }

  const graceWait = Math.max(0, (market.epochEnd + market.maxAgeSec - Math.floor(Date.now() / 1000) + 2) * 1000);
  await new Promise((r) => setTimeout(r, graceWait));

  const { data: sData } = await fetchJsonRetry(`${BASE}/api/demo/settle`, {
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
  const actualDelta = BigInt(balAfterClaim - balBeforeClaim);
  const exp = expectedPayout(side, SIZE_LAMPORTS, BigInt(market.rv), BigInt(market.strikeK), market.isVoid);
  const reconciled = actualDelta + 5000n === exp;
  const elapsedSec = Number(((Date.now() - tStart) / 1000).toFixed(1));
  const winner = market.isVoid ? "VOID" : BigInt(market.rv) > BigInt(market.strikeK) ? "Long Wild" : "Short Wild";

  return {
    game: gameIdx,
    wallet: keypair.publicKey.toBase58(),
    side: side === 0 ? "Long Wild" : "Short Wild",
    marketPda: market.marketPda,
    samples: market.sampleCount,
    returns: market.returnsCount,
    rv: market.rv,
    strikeK: market.strikeK,
    winner,
    isVoid: market.isVoid,
    err429Count,
    reconciled,
    expectedPayoutLamports: exp.toString(),
    actualClaimDeltaLamports: (actualDelta + 5000n).toString(),
    elapsedSec,
    settleTx: sData.tx,
    claimTx: claimSig,
  };
}

async function main() {
  const connection = new web3.Connection(RPC, "confirmed");
  const keypairs = [0, 1, 2, 3].map(() => web3.Keypair.generate());

  for (let i = 0; i < 4; i++) {
    const side = i % 2; // 0=Long, 1=Short
    const { data: d } = await fetchJsonRetry(`${BASE}/api/drip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pubkey: keypairs[i].publicKey.toBase58(), side, sizeLamports: 10_000_000 }),
    });
    console.log(`Funded kp${i + 1} (${side === 0 ? "Long" : "Short"}): ${keypairs[i].publicKey.toBase58()} (${d.topUpLamports} lamports)`);
    await new Promise((r) => setTimeout(r, 1200));
  }

  const results = [];
  for (let round = 0; round < 2; round++) {
    console.log(`--- Starting concurrent batch ${round + 1} (4 simultaneous games) ---`);
    const batch = await Promise.all(
      keypairs.map((kp, idx) => runGame(connection, round * 4 + idx + 1, kp, idx % 2))
    );
    for (const r of batch) {
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }

  const voids = results.filter((r) => r.isVoid).length;
  const total429s = results.reduce((a, r) => a + r.err429Count, 0);
  const allReconciled = results.every((r) => r.reconciled);
  const sorted = [...results.map((r) => r.elapsedSec)].sort((a, b) => a - b);
  const medianSec = sorted[Math.floor(sorted.length / 2)];

  console.log("CONCURRENT_SUMMARY:", JSON.stringify({
    totalGames: results.length,
    voids,
    total429s,
    allReconciled,
    medianSec,
  }, null, 2));

  const md = `# 2x4 Concurrent Demo Soak Results (8 Games)

- **Concurrency:** 4 simultaneous games x 2 rounds (4 distinct funded keypairs, no balance overlap)
- **Total Games:** ${results.length}
- **Voids:** ${voids}
- **HTTP 429s:** ${total429s}
- **All Payouts Reconciled:** ${allReconciled}
- **Median Duration:** ${medianSec}s

| # | Side | Samples (N) | RV | K | Winner | Void | 429s | Reconciled | Duration | Market |
|---|---|---|---|---|---|---|---|---|---|---|
${results
  .map(
    (r) =>
      `| ${r.game} | ${r.side} | ${r.samples} (${r.returns}) | ${r.rv} | ${r.strikeK} | ${r.winner} | ${r.isVoid} | ${r.err429Count} | ${r.reconciled} | ${r.elapsedSec}s | [Explorer](https://explorer.solana.com/address/${r.marketPda}?cluster=devnet) |`
  )
  .join("\n")}
`;
  fs.writeFileSync(path.resolve("evidence/concurrent_soak.md"), md, "utf8");
  console.log("Wrote evidence/concurrent_soak.md");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
