import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const web3 = require("../app/node_modules/@solana/web3.js");

const RPC = "https://varry.vercel.app/api/rpc";
const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const DISC_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49]);

async function main() {
  const connection = new web3.Connection(RPC, "confirmed");
  const vaultPda = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
  const times = [];

  for (let i = 0; i < 5; i++) {
    const user = web3.Keypair.generate();
    // Drip exact Long 0.01 SOL needs
    const dripRes = await fetch("https://varry.vercel.app/api/drip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pubkey: user.publicKey.toBase58(), side: 0, sizeLamports: 10_000_000 }),
    });
    const dripData = await dripRes.json();
    if (!dripData.ok) throw new Error(`Drip ${i} failed: ${JSON.stringify(dripData)}`);

    // Create a fresh demo market (15s lead time)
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
    data.writeBigUInt64LE(10_000_000n, 9);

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

    const t0 = Date.now();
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
    const elapsedMs = Date.now() - t0;
    if (!confirmed) throw new Error(`open_position ${i} timed out`);
    times.push({ run: i + 1, sig, elapsedMs, sec: (elapsedMs / 1000).toFixed(2) });
    console.log(JSON.stringify(times[times.length - 1]));
  }

  console.log("SUMMARY:", JSON.stringify({
    runs: times.length,
    maxSec: Math.max(...times.map((t) => Number(t.sec))),
    avgSec: (times.reduce((a, b) => a + Number(b.sec), 0) / times.length).toFixed(2),
    allUnder15s: times.every((t) => Number(t.sec) < 15),
  }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
