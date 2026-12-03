import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import * as web3 from "@solana/web3.js";
import * as fs from "fs";

const PYTH_FEED = new web3.PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
const PYTH_OWNER = new web3.PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const STRIKE_K = new BN(956243);
const N_MIN = 12;
const MAX_AGE_SEC = 45;
const MAX_GAP_SEC = 45;
const EPOCH_DURATION_SEC = 600;
const START_LEAD_SEC = 90;
const SIZE_S = new BN(10_000_000); // 0.01 SOL

const LOG_PATH = "evidence/real_epoch_1.jsonl";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function logEvent(obj: Record<string, any>) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...obj });
  fs.appendFileSync(LOG_PATH, line + "\n", "utf8");
  console.log(line);
}

function u64Le(n: number | BN): Buffer {
  return new BN(n).toArrayLike(Buffer, "le", 8);
}

async function getChainTime(connection: web3.Connection): Promise<number> {
  try {
    const slot = await connection.getSlot("finalized");
    const t = await connection.getBlockTime(slot);
    if (t !== null) return t;
  } catch (_e) {}
  return Math.floor(Date.now() / 1000);
}

async function main() {
  fs.mkdirSync("evidence", { recursive: true });
  fs.writeFileSync(LOG_PATH, "", "utf8");

  const envProvider = anchor.AnchorProvider.env();
  const connection = new web3.Connection(envProvider.connection.rpcEndpoint, "confirmed");
  const provider = new anchor.AnchorProvider(connection, envProvider.wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const idl = JSON.parse(fs.readFileSync("target/idl/varry.json", "utf8"));
  const program = new Program(idl, provider) as Program<any>;
  const admin = provider.wallet as anchor.Wallet;

  const [vaultPda] = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], program.programId);

  const marketId = Math.floor(Date.now() / 1000);
  const [marketPda] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("market"), u64Le(marketId)],
    program.programId
  );

  const now = await getChainTime(connection);
  const epochStart = now + START_LEAD_SEC;
  const epochEnd = epochStart + EPOCH_DURATION_SEC;

  logEvent({
    event: "start",
    programId: program.programId.toBase58(),
    marketId,
    marketPda: marketPda.toBase58(),
    epochStart,
    epochEnd,
    strikeK: STRIKE_K.toString(),
    nMin: N_MIN,
    maxAgeSec: MAX_AGE_SEC,
    maxGapSec: MAX_GAP_SEC,
  });

  const createTx = await program.methods
    .createMarket(
      new BN(marketId),
      PYTH_FEED,
      PYTH_OWNER,
      -8,
      new BN(epochStart),
      new BN(epochEnd),
      STRIKE_K,
      N_MIN,
      false,
      new BN(MAX_AGE_SEC),
      new BN(MAX_GAP_SEC)
    )
    .accounts({
      vault: vaultPda,
      market: marketPda,
      admin: admin.publicKey,
      systemProgram: web3.SystemProgram.programId,
    })
    .rpc();
  logEvent({ event: "create_market", tx: createTx });

  const longUser = web3.Keypair.generate();
  const shortUser = web3.Keypair.generate();

  for (const [label, kp, amt] of [
    ["longUser", longUser, 20_000_000],
    ["shortUser", shortUser, 40_000_000],
  ] as const) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const tx = new web3.Transaction({ feePayer: admin.publicKey, blockhash, lastValidBlockHeight }).add(
      web3.SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: kp.publicKey, lamports: amt })
    );
    tx.sign(admin.payer);
    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    logEvent({ event: "fund_user", label, pubkey: kp.publicKey.toBase58(), lamports: amt, tx: sig });
    await sleep(1200);
  }

  const [longPosPda] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), longUser.publicKey.toBuffer()],
    program.programId
  );
  const openLongTx = await program.methods
    .openPosition(0, SIZE_S)
    .accounts({
      vault: vaultPda,
      market: marketPda,
      position: longPosPda,
      user: longUser.publicKey,
      systemProgram: web3.SystemProgram.programId,
    })
    .signers([longUser])
    .rpc();
  logEvent({ event: "open_long", tx: openLongTx, size: SIZE_S.toString() });
  await sleep(1200);

  const [shortPosPda] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), shortUser.publicKey.toBuffer()],
    program.programId
  );
  const openShortTx = await program.methods
    .openPosition(1, SIZE_S)
    .accounts({
      vault: vaultPda,
      market: marketPda,
      position: shortPosPda,
      user: shortUser.publicKey,
      systemProgram: web3.SystemProgram.programId,
    })
    .signers([shortUser])
    .rpc();
  logEvent({ event: "open_short", tx: openShortTx, size: SIZE_S.toString() });

  // Wait until epochStart
  while ((await getChainTime(connection)) < epochStart) {
    await sleep(2000);
  }
  logEvent({ event: "epoch_started" });

  // Crank loop: poll every 5s, post only when publish_time > lastPostedPubTime and in [epochStart, epochEnd)
  let lastPostedPubTime = 0;
  let lastPostWallMs = 0;
  while (true) {
    const chainNow = await getChainTime(connection);
    if (chainNow >= epochEnd + 10) break;

    const info = await connection.getAccountInfo(PYTH_FEED, "confirmed");
    if (info && info.data.length >= 133) {
      const pubTime = Number(info.data.readBigInt64LE(93));
      const price = info.data.readBigInt64LE(73).toString();
      if (pubTime > lastPostedPubTime && pubTime >= epochStart && pubTime < epochEnd) {
        const sinceLastSend = Date.now() - lastPostWallMs;
        if (sinceLastSend < 1500) await sleep(1500 - sinceLastSend);
        try {
          const sampleTx = await program.methods
            .postSample()
            .accounts({ market: marketPda, feedAccount: PYTH_FEED })
            .rpc();
          lastPostedPubTime = pubTime;
          lastPostWallMs = Date.now();
          logEvent({ event: "post_sample", pubTime, price, tx: sampleTx });
        } catch (err: any) {
          logEvent({ event: "post_sample_error", pubTime, error: err?.message ?? String(err) });
        }
      }
    }
    await sleep(5000);
  }

  // Wait until epochEnd + MAX_AGE_SEC
  while ((await getChainTime(connection)) < epochEnd + MAX_AGE_SEC + 2) {
    await sleep(2000);
  }

  const settleTx = await program.methods
    .settle()
    .accounts({ vault: vaultPda, market: marketPda })
    .rpc();
  const marketAcc: any = await (program.account as any).market.fetch(marketPda);
  logEvent({
    event: "settle",
    tx: settleTx,
    isVoid: marketAcc.isVoid,
    sampleCount: marketAcc.sampleCount,
    firstPublishTime: marketAcc.firstPublishTime.toString(),
    lastPublishTime: marketAcc.lastPublishTime.toString(),
    rv: marketAcc.rv.toString(),
    strikeK: marketAcc.strikeK.toString(),
  });
  await sleep(1500);

  const longBefore = await connection.getBalance(longUser.publicKey, "confirmed");
  const claimLongTx = await program.methods
    .claim()
    .accounts({ market: marketPda, position: longPosPda, user: longUser.publicKey })
    .signers([longUser])
    .rpc();
  const longAfter = await connection.getBalance(longUser.publicKey, "confirmed");
  await sleep(1500);

  const shortBefore = await connection.getBalance(shortUser.publicKey, "confirmed");
  const claimShortTx = await program.methods
    .claim()
    .accounts({ market: marketPda, position: shortPosPda, user: shortUser.publicKey })
    .signers([shortUser])
    .rpc();
  const shortAfter = await connection.getBalance(shortUser.publicKey, "confirmed");

  logEvent({
    event: "claims_complete",
    claimLongTx,
    longBalanceBefore: longBefore,
    longBalanceAfter: longAfter,
    longDelta: longAfter - longBefore,
    claimShortTx,
    shortBalanceBefore: shortBefore,
    shortBalanceAfter: shortAfter,
    shortDelta: shortAfter - shortBefore,
  });
}

main().catch((err) => {
  logEvent({ event: "fatal_error", error: err?.message ?? String(err) });
  process.exit(1);
});
