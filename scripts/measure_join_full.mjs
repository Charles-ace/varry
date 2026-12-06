import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const web3 = require("../app/node_modules/@solana/web3.js");

const RPC = "https://varry.vercel.app/api/rpc";
const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const DISC_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49]);

async function main() {
  const connection = new web3.Connection(RPC, "confirmed");
  const vaultPda = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
  const user = web3.Keypair.generate();

  // Fund once with enough for 8 x 0.001 SOL Longs + rent + fees (~0.025 SOL via 2 drips or reuse? Wait: /api/drip max is 0.0522 SOL!)
  const dripRes = await fetch("https://varry.vercel.app/api/drip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pubkey: user.publicKey.toBase58(), side: 0, sizeLamports: 50_000_000 }),
  });
  const dripData = await dripRes.json();
  if (!dripData.ok) throw new Error(`Drip failed: ${JSON.stringify(dripData)}`);

  const statusBefore = await (await fetch("https://varry.vercel.app/api/real/status")).json();
  const adminBefore = statusBefore.adminBalanceLamports;

  const fullTimes = [];
  for (let i = 0; i < 8; i++) {
    const t0 = Date.now();
    const createRes = await fetch("https://varry.vercel.app/api/demo/create", { method: "POST" });
    const createData = await createRes.json();
    if (!createData.ok) throw new Error(`Create ${i} failed: ${JSON.stringify(createData)}`);
    const marketPda = new web3.PublicKey(createData.market.marketPda);
    const posPda = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), marketPda.toBuffer(), user.publicKey.toBuffer()],
      PROGRAM_ID
    )[0];

    const data = Buffer.alloc(17);
    DISC_OPEN_POSITION.copy(data, 0);
    data.writeUInt8(0, 8);
    data.writeBigUInt64LE(1_000_000n, 9);

    const ix = new web3.TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: vaultPda, isSigner: false, isWritable: true },
        { pubkey: marketPda, isSigner: false, isWritable: true },
        { pubkey: posPda, isSigner: false, isWritable: true },
        { pubkey: user.publicKey, isSigner: true, isWritable: true },
        { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    });

    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const tx = new web3.Transaction({ feePayer: user.publicKey, blockhash, lastValidBlockHeight }).add(ix);
    tx.sign(user);

    const sig = await connection.sendRawTransaction(tx.serialize());
    let confirmed = false;
    for (let p = 0; p < 30; p++) {
      const st = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const v = st?.value?.[0];
      if (v?.err) throw new Error(`open_position ${i} err: ${JSON.stringify(v.err)}`);
      if (v?.confirmationStatus === "confirmed" || v?.confirmationStatus === "finalized") {
        confirmed = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    const elapsedSec = (Date.now() - t0) / 1000;
    if (!confirmed) throw new Error(`open_position ${i} timed out`);
    fullTimes.push(Number(elapsedSec.toFixed(2)));
    console.log(JSON.stringify({ run: i + 1, fullPathSec: Number(elapsedSec.toFixed(2)), sig }));
  }

  const statusAfter = await (await fetch("https://varry.vercel.app/api/real/status")).json();
  const adminAfter = statusAfter.adminBalanceLamports;
  const adminPerGameLamports = Math.round((adminBefore - adminAfter) / 8);

  const sorted = [...fullTimes].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
  const max = sorted[sorted.length - 1];
  const recommendedLead = Math.max(20, Math.min(30, Math.round(p95 + 8)));

  console.log("SUMMARY:", JSON.stringify({
    runs: fullTimes.length,
    p50Sec: p50,
    p95Sec: p95,
    maxSec: max,
    recommendedLeadSec: recommendedLead,
    adminBeforeSol: (adminBefore / 1e9).toFixed(6),
    adminAfterSol: (adminAfter / 1e9).toFixed(6),
    adminPerGameSol: (adminPerGameLamports / 1e9).toFixed(6),
    measuredCadenceSec: statusAfter.measuredCadenceSec,
    computedMaxGapSec: statusAfter.computedMaxGapSec,
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
