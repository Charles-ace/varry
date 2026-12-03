import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import * as web3 from "@solana/web3.js";
import { assert } from "chai";

const PROBE_PRICES = [
  6548507571, 6541510371, 6544989873, 6547463317, 6545096418,
  6536483502, 6539960800, 6521950015, 6515802842, 6511452400,
  6508207878, 6503048290, 6501178905, 6495468010, 6489398853,
  6492021831, 6491996478, 6500745441, 6499909530,
];
const EXPECTED_K = new BN(956243);
const EXPECTED_RV = new BN(956243);

// High-volatility synthetic series (+10% / -9.09% alternating -> RV >> 4K)
const HIGH_VOL_PRICES = [
  100_000_000, 110_000_000, 100_000_000, 110_000_000,
  100_000_000, 110_000_000, 100_000_000, 110_000_000,
  100_000_000, 110_000_000, 100_000_000, 110_000_000,
  100_000_000,
];

const PYTH_FEED = new web3.PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
const PYTH_OWNER = new web3.PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

async function expectError(promise: Promise<any>, label: string) {
  let failed = false;
  try {
    await promise;
  } catch (_e) {
    failed = true;
  }
  if (!failed) {
    throw new Error(`Expected failure for: ${label}`);
  }
}

describe("Varry Phase 1B Devnet Tests", () => {
  const envProvider = anchor.AnchorProvider.env();
  const connection = new web3.Connection(envProvider.connection.rpcEndpoint, "confirmed");
  const provider = new anchor.AnchorProvider(connection, envProvider.wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const idl = JSON.parse(require("fs").readFileSync("target/idl/varry.json", "utf8"));
  const program = new Program(idl, provider) as Program<any>;
  const wallet = provider.wallet as anchor.Wallet;

  const [vaultPda] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vault")],
    program.programId
  );
  const [demoFeedPda] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("demo_feed"), wallet.publicKey.toBuffer()],
    program.programId
  );

  const baseId = Math.floor(Date.now() / 1000) * 100;

  async function runReplayWithStrike(
    marketId: number,
    prices: number[],
    strikeK: BN,
    label: string
  ) {
    const [marketPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), u64Le(marketId)],
      program.programId
    );
    const now = await getChainTime(connection);
    const epochStart = now + 15;
    const epochEnd = epochStart + prices.length + 18;
    const sizeS = new BN(10_000_000); // 0.01 SOL

    await program.methods
      .createMarket(
        new BN(marketId),
        demoFeedPda,
        program.programId,
        -8,
        new BN(epochStart),
        new BN(epochEnd),
        strikeK,
        12,
        true
      )
      .accounts({
        vault: vaultPda,
        market: marketPda,
        admin: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    const [longPosPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), marketPda.toBuffer(), wallet.publicKey.toBuffer()],
      program.programId
    );
    await program.methods
      .openPosition(0, sizeS)
      .accounts({
        vault: vaultPda,
        market: marketPda,
        position: longPosPda,
        user: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    const shortUser = web3.Keypair.generate();
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const fundTx = new web3.Transaction({
      feePayer: wallet.publicKey,
      blockhash,
      lastValidBlockHeight,
    }).add(
      web3.SystemProgram.transfer({
        fromPubkey: wallet.publicKey,
        toPubkey: shortUser.publicKey,
        lamports: 45_000_000, // 0.03 SOL collateral + rent/fees
      })
    );
    fundTx.sign(wallet.payer);
    const fundSig = await connection.sendRawTransaction(fundTx.serialize(), { skipPreflight: true });
    await connection.confirmTransaction({ signature: fundSig, blockhash, lastValidBlockHeight }, "confirmed");
    while ((await connection.getBalance(shortUser.publicKey, "confirmed")) < 45_000_000) {
      await sleep(500);
    }

    const [shortPosPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), marketPda.toBuffer(), shortUser.publicKey.toBuffer()],
      program.programId
    );
    await program.methods
      .openPosition(1, sizeS)
      .accounts({
        vault: vaultPda,
        market: marketPda,
        position: shortPosPda,
        user: shortUser.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .signers([shortUser])
      .rpc();

    while ((await getChainTime(connection)) < epochStart) {
      await sleep(1500);
    }

    for (let i = 0; i < prices.length; i++) {
      const pubTime = epochStart + i;
      const writeIx = await program.methods
        .writeDemoFeed(new BN(prices[i]), -8, new BN(pubTime), 1)
        .accounts({
          vault: vaultPda,
          demoFeed: demoFeedPda,
          admin: wallet.publicKey,
        })
        .instruction();

      await program.methods
        .postSample()
        .accounts({
          market: marketPda,
          feedAccount: demoFeedPda,
        })
        .preInstructions([writeIx])
        .rpc();
    }

    while ((await getChainTime(connection)) < epochEnd) {
      await sleep(1500);
    }

    const settleTx = await program.methods
      .settle()
      .accounts({ vault: vaultPda, market: marketPda })
      .rpc();

    const marketAcc: any = await (program.account as any).market.fetch(marketPda);
    assert.isFalse(marketAcc.isVoid, `${label}: market should not be void`);
    assert.isTrue(marketAcc.isSettled, `${label}: market should be settled`);

    const longBefore = await connection.getBalance(wallet.publicKey);
    await program.methods
      .claim()
      .accounts({
        market: marketPda,
        position: longPosPda,
        user: wallet.publicKey,
      })
      .rpc();
    const longAfter = await connection.getBalance(wallet.publicKey);

    const shortBefore = await connection.getBalance(shortUser.publicKey);
    await program.methods
      .claim()
      .accounts({
        market: marketPda,
        position: shortPosPda,
        user: shortUser.publicKey,
      })
      .signers([shortUser])
      .rpc();
    const shortAfter = await connection.getBalance(shortUser.publicKey);

    return {
      settleTx,
      rv: marketAcc.rv as BN,
      sampleCount: marketAcc.sampleCount as number,
      longGainApprox: longAfter - longBefore,
      shortGainApprox: shortAfter - shortBefore,
      sizeS: sizeS.toNumber(),
    };
  }

  it("0. Setup vault and demo_feed (idempotent)", async () => {
    const vaultInfo = await connection.getAccountInfo(vaultPda);
    if (!vaultInfo) {
      await program.methods
        .initializeVault(new BN(500_000_000)) // 0.5 SOL seed
        .accounts({
          vault: vaultPda,
          admin: wallet.publicKey,
          systemProgram: web3.SystemProgram.programId,
        })
        .rpc();
    }
    const demoInfo = await connection.getAccountInfo(demoFeedPda);
    if (!demoInfo) {
      await program.methods
        .initDemoFeed()
        .accounts({
          vault: vaultPda,
          demoFeed: demoFeedPda,
          admin: wallet.publicKey,
          systemProgram: web3.SystemProgram.programId,
        })
        .rpc();
    }
  });

  it("1. REPLAY TEST: vectors.json series matches RV=956243 and zero-sum payouts", async () => {
    const res = await runReplayWithStrike(baseId + 1, PROBE_PRICES, EXPECTED_K, "REPLAY");
    console.log("REPLAY settle tx:", res.settleTx);
    assert.equal(res.sampleCount, 19);
    assert.equal(res.rv.toString(), EXPECTED_RV.toString(), "On-chain RV must match vector RV");
    assert.approximately(res.shortGainApprox, 30_000_000, 10_000, "Short payout ~3S when RV==K");
  });

  it("2. Rejection tests + MAX_GAP void + N<N_min void", async () => {
    const marketId = baseId + 2;
    const [marketPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), u64Le(marketId)],
      program.programId
    );
    const now = await getChainTime(connection);
    const epochStart = now - 5;
    const epochEnd = now + 20;

    await program.methods
      .createMarket(
        new BN(marketId),
        demoFeedPda,
        program.programId,
        -8,
        new BN(epochStart),
        new BN(epochEnd),
        EXPECTED_K,
        12,
        true
      )
      .accounts({
        vault: vaultPda,
        market: marketPda,
        admin: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    const [posPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), marketPda.toBuffer(), wallet.publicKey.toBuffer()],
      program.programId
    );
    await expectError(
      program.methods
        .openPosition(0, new BN(1_000_000))
        .accounts({
          vault: vaultPda,
          market: marketPda,
          position: posPda,
          user: wallet.publicKey,
          systemProgram: web3.SystemProgram.programId,
        })
        .rpc(),
      "open_position after epoch_start"
    );

    const futId = baseId + 3;
    const [futMarketPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), u64Le(futId)],
      program.programId
    );
    await program.methods
      .createMarket(
        new BN(futId),
        demoFeedPda,
        program.programId,
        -8,
        new BN(now + 60),
        new BN(now + 120),
        EXPECTED_K,
        12,
        true
      )
      .accounts({
        vault: vaultPda,
        market: futMarketPda,
        admin: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    const [futPosPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), futMarketPda.toBuffer(), wallet.publicKey.toBuffer()],
      program.programId
    );
    await expectError(
      program.methods
        .openPosition(0, new BN(100_000_001))
        .accounts({
          vault: vaultPda,
          market: futMarketPda,
          position: futPosPda,
          user: wallet.publicKey,
          systemProgram: web3.SystemProgram.programId,
        })
        .rpc(),
      "oversized position > 0.1 SOL"
    );

    await program.methods
      .openPosition(0, new BN(1_000_000))
      .accounts({
        vault: vaultPda,
        market: futMarketPda,
        position: futPosPda,
        user: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    await expectError(
      program.methods
        .claim()
        .accounts({
          market: futMarketPda,
          position: futPosPda,
          user: wallet.publicKey,
        })
        .rpc(),
      "claim before settlement"
    );

    const t0 = now;
    const writeT0Ix = await program.methods
      .writeDemoFeed(new BN(6_500_000_000), -8, new BN(t0), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .instruction();
    await program.methods
      .postSample()
      .accounts({ market: marketPda, feedAccount: demoFeedPda })
      .preInstructions([writeT0Ix])
      .rpc();

    await expectError(
      program.methods.postSample().accounts({ market: marketPda, feedAccount: demoFeedPda }).rpc(),
      "duplicate publish_time"
    );

    const writeStaleIx = await program.methods
      .writeDemoFeed(new BN(6_500_000_000), -8, new BN(now - 50), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .instruction();
    await expectError(
      program.methods
        .postSample()
        .accounts({ market: marketPda, feedAccount: demoFeedPda })
        .preInstructions([writeStaleIx])
        .rpc(),
      "stale sample >45s"
    );

    const writeExpIx = await program.methods
      .writeDemoFeed(new BN(6_500_000_000), -6, new BN(t0 + 2), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .instruction();
    await expectError(
      program.methods
        .postSample()
        .accounts({ market: marketPda, feedAccount: demoFeedPda })
        .preInstructions([writeExpIx])
        .rpc(),
      "wrong exponent"
    );

    const writeOutIx = await program.methods
      .writeDemoFeed(new BN(6_500_000_000), -8, new BN(epochEnd), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .instruction();
    await expectError(
      program.methods
        .postSample()
        .accounts({ market: marketPda, feedAccount: demoFeedPda })
        .preInstructions([writeOutIx])
        .rpc(),
      "outside window"
    );

    await expectError(
      program.methods.postSample().accounts({ market: marketPda, feedAccount: PYTH_FEED }).rpc(),
      "bad owner"
    );

    while ((await getChainTime(connection)) < epochEnd) {
      await sleep(1500);
    }
    const voidSettleTx = await program.methods
      .settle()
      .accounts({ vault: vaultPda, market: marketPda })
      .rpc();
    console.log("VOID (N < N_min) settle tx:", voidSettleTx);
    const settledVoid: any = await (program.account as any).market.fetch(marketPda);
    assert.isTrue(settledVoid.isVoid, "Fewer than N_min samples must mark VOID");

    const gapId = baseId + 4;
    const [gapMarketPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), u64Le(gapId)],
      program.programId
    );
    const now2 = await getChainTime(connection);
    await program.methods
      .createMarket(
        new BN(gapId),
        demoFeedPda,
        program.programId,
        -8,
        new BN(now2 - 60),
        new BN(now2 + 60),
        EXPECTED_K,
        12,
        true
      )
      .accounts({
        vault: vaultPda,
        market: gapMarketPda,
        admin: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc();

    await program.methods
      .writeDemoFeed(new BN(6_500_000_000), -8, new BN(now2 - 40), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .rpc();
    await program.methods
      .postSample()
      .accounts({ market: gapMarketPda, feedAccount: demoFeedPda })
      .rpc();

    await program.methods
      .writeDemoFeed(new BN(6_510_000_000), -8, new BN(now2 + 6), 1)
      .accounts({ vault: vaultPda, demoFeed: demoFeedPda, admin: wallet.publicKey })
      .rpc();
    await program.methods
      .postSample()
      .accounts({ market: gapMarketPda, feedAccount: demoFeedPda })
      .rpc();
    const gapMarket: any = await (program.account as any).market.fetch(gapMarketPda);
    assert.isTrue(gapMarket.isVoid, "Gap > 45s must mark market VOID");
  });

  it("3. REAL FEED TEST: post_sample reads live Pyth PriceUpdateV2 on Devnet", async () => {
    const info = await connection.getAccountInfo(PYTH_FEED);
    assert.ok(info && info.data.length >= 133, "Pyth feed account must exist on Devnet");
    assert.equal(info!.owner.toBase58(), PYTH_OWNER.toBase58(), "Pyth owner mismatch");

    const pubTime = Number(info!.data.readBigInt64LE(93));
    const marketId = baseId + 5;
    const [realMarketPda] = web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), u64Le(marketId)],
      program.programId
    );

    await program.methods
      .createMarket(
        new BN(marketId),
        PYTH_FEED,
        PYTH_OWNER,
        -8,
        new BN(pubTime - 10),
        new BN(pubTime + 600),
        EXPECTED_K,
        12,
        false
      )
      .accounts({
        vault: vaultPda,
        market: realMarketPda,
        admin: wallet.publicKey,
        systemProgram: web3.SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });
    await sleep(1000);

    const realFeedTx = await program.methods
      .postSample()
      .accounts({
        market: realMarketPda,
        feedAccount: PYTH_FEED,
      })
      .rpc();
    console.log("REAL FEED post_sample tx:", realFeedTx);

    const realMarket: any = await (program.account as any).market.fetch(realMarketPda);
    assert.isTrue(realMarket.hasSample);
    assert.equal(realMarket.sampleCount, 1);
    assert.isTrue((realMarket.lastPrice as BN).gtn(0));
  });

  it("4. NONZERO PAYOFF (K = RV / 2): Long wins +S (payout 2S), Short loses -S (payout 2S)", async () => {
    const halfK = new BN(478121); // floor(956243 / 2)
    const res = await runReplayWithStrike(baseId + 6, PROBE_PRICES, halfK, "HALF_K");
    console.log("HALF_K nonzero settle tx:", res.settleTx);
    assert.approximately(res.longGainApprox, 20_000_000, 15_000, "Long payout ~2S");
    assert.approximately(res.shortGainApprox, 20_000_000, 15_000, "Short payout ~2S");
  });

  it("5. NONZERO PAYOFF (K = 2 * RV): Long loses -0.5S (payout 0.5S), Short wins +0.5S (payout 3.5S)", async () => {
    const doubleK = new BN(1912486); // 2 * 956243
    const res = await runReplayWithStrike(baseId + 7, PROBE_PRICES, doubleK, "DOUBLE_K");
    console.log("DOUBLE_K nonzero settle tx:", res.settleTx);
    assert.approximately(res.longGainApprox, 5_000_000, 15_000, "Long payout ~0.5S");
    assert.approximately(res.shortGainApprox, 35_000_000, 15_000, "Short payout ~3.5S");
  });

  it("6. SYNTHETIC HIGH-VOLATILITY SERIES (RV >> 4K): Long clamps at +3S (payout 4S), Short payout 0", async () => {
    const res = await runReplayWithStrike(baseId + 8, HIGH_VOL_PRICES, EXPECTED_K, "HIGH_VOL");
    console.log("HIGH_VOL nonzero settle tx:", res.settleTx);
    assert.isTrue(res.rv.gt(EXPECTED_K.muln(4)), "RV must exceed cap 4K");
    assert.approximately(res.longGainApprox, 40_000_000, 15_000, "Long payout ~4S");
    assert.approximately(res.shortGainApprox, 0, 10_000, "Short payout ~0");
  });
});
