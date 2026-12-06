import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const web3 = require("../app/node_modules/@solana/web3.js");

const BASE = "https://varry.vercel.app";
const RPC = `${BASE}/api/rpc`;
const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const DISC_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49]);
const DISC_CLAIM = Buffer.from([62, 198, 214, 193, 213, 159, 108, 210]);
const SIZE_LAMPORTS = 2_000_000n;

async function confirmByPolling(connection, sig) {
  for (let i = 0; i < 45; i++) {
    const st = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
    const v = st?.value?.[0];
    if (v?.err) throw new Error(`Tx ${sig} failed: ${JSON.stringify(v.err)}`);
    if (v?.confirmationStatus === "confirmed" || v?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Tx ${sig} timed out`);
}

async function main() {
  const connection = new web3.Connection(RPC, "confirmed");
  const kp = web3.Keypair.generate();
  const drip = await (await fetch(`${BASE}/api/drip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pubkey: kp.publicKey.toBase58(), side: 0, sizeLamports: Number(SIZE_LAMPORTS) }),
  })).json();
  if (!drip.ok) throw new Error(`Drip failed: ${JSON.stringify(drip)}`);

  const cData = await (await fetch(`${BASE}/api/demo/create`, { method: "POST" })).json();
  if (!cData.ok) throw new Error(`Create failed: ${JSON.stringify(cData)}`);
  let market = cData.market;
  const marketPda = new web3.PublicKey(market.marketPda);
  const vaultPda = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
  const posPda = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), kp.publicKey.toBuffer()],
    PROGRAM_ID
  )[0];

  const data = Buffer.alloc(17);
  DISC_OPEN_POSITION.copy(data, 0);
  data.writeUInt8(0, 8);
  data.writeBigUInt64LE(SIZE_LAMPORTS, 9);
  const bh = await connection.getLatestBlockhash("confirmed");
  const joinTx = new web3.Transaction({ feePayer: kp.publicKey, ...bh }).add(
    new web3.TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: vaultPda, isSigner: false, isWritable: true },
        { pubkey: marketPda, isSigner: false, isWritable: true },
        { pubkey: posPda, isSigner: false, isWritable: true },
        { pubkey: kp.publicKey, isSigner: true, isWritable: true },
        { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    })
  );
  joinTx.sign(kp);
  const joinSig = await connection.sendRawTransaction(joinTx.serialize());
  await confirmByPolling(connection, joinSig);

  const waitMs = Math.max(0, (market.epochStart - Math.floor(Date.now() / 1000)) * 1000 + 1000);
  await new Promise((r) => setTimeout(r, waitMs));
  while (Math.floor(Date.now() / 1000) < market.epochEnd) {
    try {
      const td = await (await fetch(`${BASE}/api/demo/tick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ marketPda: market.marketPda }),
      })).json();
      if (td.market) market = td.market;
    } catch {}
    await new Promise((r) => setTimeout(r, 5500));
  }

  const graceWait = Math.max(0, (market.epochEnd + market.maxAgeSec - Math.floor(Date.now() / 1000) + 2) * 1000);
  await new Promise((r) => setTimeout(r, graceWait));
  const sData = await (await fetch(`${BASE}/api/demo/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marketPda: market.marketPda }),
  })).json();
  if (!sData.ok) throw new Error(`Settle failed: ${JSON.stringify(sData)}`);
  market = sData.market;

  const bh2 = await connection.getLatestBlockhash("confirmed");
  const claimTx = new web3.Transaction({ feePayer: kp.publicKey, ...bh2 }).add(
    new web3.TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: marketPda, isSigner: false, isWritable: true },
        { pubkey: posPda, isSigner: false, isWritable: true },
        { pubkey: kp.publicKey, isSigner: true, isWritable: true },
      ],
      data: DISC_CLAIM,
    })
  );
  claimTx.sign(kp);
  const claimSig = await connection.sendRawTransaction(claimTx.serialize());
  await confirmByPolling(connection, claimSig);

  console.log(JSON.stringify({
    marketPda: market.marketPda,
    samples: market.sampleCount,
    returns: market.returnsCount,
    rv: market.rv,
    strikeK: market.strikeK,
    isVoid: market.isVoid,
    createTx: cData.tx,
    joinTx: joinSig,
    settleTx: sData.tx,
    claimTx: claimSig,
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
