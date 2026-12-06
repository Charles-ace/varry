import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const web3 = require(path.resolve("app/node_modules/@solana/web3.js"));

const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const DISC_SETTLE = Buffer.from([175, 42, 185, 87, 144, 131, 102, 212]);
const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";

function getVaultPda() {
  return web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
}

function buildSettleIx(vaultPda, marketPda) {
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: marketPda, isSigner: false, isWritable: true },
    ],
    data: DISC_SETTLE,
  });
}

async function confirmByPolling(connection, sig) {
  for (let i = 0; i < 30; i++) {
    const res = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
    const st = res?.value?.[0];
    if (st?.err) throw new Error(`Tx ${sig} failed: ${JSON.stringify(st.err)}`);
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Tx ${sig} timed out waiting for confirmation`);
}

async function readVaultLocked(connection, vaultPda) {
  const info = await connection.getAccountInfo(vaultPda, "confirmed");
  if (!info || info.data.length < 48) throw new Error("Vault account not found");
  return {
    lamports: info.lamports,
    lockedWorstCase: info.data.readBigUInt64LE(40),
  };
}

async function main() {
  const keypairPath = process.env.JANITOR_KEYPAIR_PATH;
  if (!keypairPath) {
    console.error("Missing JANITOR_KEYPAIR_PATH environment variable.");
    process.exit(1);
  }
  const secret = JSON.parse(fs.readFileSync(path.resolve(keypairPath), "utf8"));
  const janitor = web3.Keypair.fromSecretKey(Uint8Array.from(secret));
  const connection = new web3.Connection(RPC_URL, "confirmed");
  const vaultPda = getVaultPda();

  const vaultBefore = await readVaultLocked(connection, vaultPda);
  const janitorBefore = await connection.getBalance(janitor.publicKey, "confirmed");

  const slot = await connection.getSlot("confirmed");
  const chainNow = (await connection.getBlockTime(slot)) || Math.floor(Date.now() / 1000);

  const unsettled = await connection.getProgramAccounts(PROGRAM_ID, {
    commitment: "confirmed",
    filters: [
      { dataSize: 261 },
      { memcmp: { offset: 207, bytes: "1" } }, // is_settled = false (0x00)
    ],
  });

  const stale = [];
  let skippedActive = 0;
  for (const a of unsettled) {
    const d = Buffer.from(a.account.data);
    const epochEnd = Number(d.readBigInt64LE(124));
    const maxAgeSec = Number(d.readBigInt64LE(232));
    if (chainNow >= epochEnd + maxAgeSec) {
      stale.push(a.pubkey);
    } else {
      skippedActive++;
    }
  }

  let settledCount = 0;
  let voidedCount = 0;
  let alreadySettled = 0;
  let errors = 0;

  for (let i = 0; i < stale.length; i++) {
    const marketPda = stale[i];
    try {
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const tx = new web3.Transaction({
        feePayer: janitor.publicKey,
        recentBlockhash: blockhash,
      }).add(buildSettleIx(vaultPda, marketPda));
      tx.sign(janitor);
      const sig = await connection.sendRawTransaction(tx.serialize());
      await confirmByPolling(connection, sig);

      const mInfo = await connection.getAccountInfo(marketPda, "confirmed");
      const isVoid = mInfo && mInfo.data[206] !== 0;
      settledCount++;
      if (isVoid) voidedCount++;
      console.log(`Settled ${marketPda.toBase58()} (${isVoid ? "VOID" : "SETTLED"}): ${sig}`);
    } catch (err) {
      const mInfo = await connection.getAccountInfo(marketPda, "confirmed").catch(() => null);
      if (mInfo && mInfo.data[207] !== 0) {
        alreadySettled++;
      } else {
        errors++;
        console.error(`Failed ${marketPda.toBase58()}: ${err?.message || err}`);
      }
    }
    // Max 1 tx per second
    if (i < stale.length - 1) {
      await new Promise((r) => setTimeout(r, 1100));
    }
  }

  const vaultAfter = await readVaultLocked(connection, vaultPda);
  const janitorAfter = await connection.getBalance(janitor.publicKey, "confirmed");

  console.log(
    JSON.stringify(
      {
        unsettledScanned: unsettled.length,
        skippedActive,
        staleFound: stale.length,
        settledCount,
        voidedCount,
        alreadySettled,
        errors,
        lockedWorstCaseBefore: vaultBefore.lockedWorstCase.toString(),
        lockedWorstCaseAfter: vaultAfter.lockedWorstCase.toString(),
        vaultLamportsBefore: vaultBefore.lamports,
        vaultLamportsAfter: vaultAfter.lamports,
        janitorBalanceBeforeSol: janitorBefore / 1e9,
        janitorBalanceAfterSol: janitorAfter / 1e9,
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
