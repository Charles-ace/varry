import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const web3 = require("../app/node_modules/@solana/web3.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const idlPath = path.resolve(__dirname, "../app/src/idl/varry.json");
const idl = JSON.parse(fs.readFileSync(idlPath, "utf8").replace(/^\uFEFF/, ""));

const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
const PYTH_FEED = new web3.PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
const PYTH_OWNER = new web3.PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const ADMIN_PUBKEY = new web3.PublicKey("B6VNgL975XuUXTmYVsGgF2C9BsbSRnTht1sQxN5WSvec");
const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";

function ixDisc(name) {
  return crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function u64Le(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n), 0);
  return b;
}
function i64Le(n) {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n), 0);
  return b;
}
function u128Le(n) {
  const v = BigInt(n);
  const b = Buffer.alloc(16);
  b.writeBigUInt64LE(v & 0xffff_ffff_ffff_ffffn, 0);
  b.writeBigUInt64LE(v >> 64n, 8);
  return b;
}

const TYPE_SIZES = {
  u8: 1,
  i32: 4,
  u32: 4,
  i64: 8,
  u64: 8,
  u128: 16,
  bool: 1,
  pubkey: 32,
};

function verifyAgainstIdl(name, data, keys) {
  const spec = idl.instructions.find((i) => i.name === name);
  if (!spec) throw new Error(`Instruction ${name} missing from IDL`);
  const idlDisc = Buffer.from(spec.discriminator);
  const builtDisc = data.subarray(0, 8);
  if (!idlDisc.equals(builtDisc)) {
    throw new Error(`${name}: discriminator mismatch (IDL ${[...idlDisc]} vs built ${[...builtDisc]})`);
  }
  const expectedArgBytes = spec.args.reduce((acc, a) => acc + (TYPE_SIZES[a.type] ?? 0), 0);
  const actualArgBytes = data.length - 8;
  if (expectedArgBytes !== actualArgBytes) {
    throw new Error(`${name}: arg size mismatch (IDL ${expectedArgBytes}B vs built ${actualArgBytes}B)`);
  }
  if (spec.accounts.length !== keys.length) {
    throw new Error(`${name}: account count mismatch (IDL ${spec.accounts.length} vs built ${keys.length})`);
  }
  return {
    name,
    discOk: true,
    argBytes: actualArgBytes,
    accounts: keys.length,
    argsOrder: spec.args.map((a) => `${a.name}:${a.type}`).join(", ") || "(none)",
  };
}

async function simulateIx(connection, feePayer, ix, blockhash) {
  const tx = new web3.Transaction({ feePayer, recentBlockhash: blockhash }).add(ix);
  const res = await connection.simulateTransaction(tx, undefined, false);
  return {
    err: res.value.err,
    logsTail: (res.value.logs || []).slice(-3),
  };
}

async function main() {
  const connection = new web3.Connection(RPC_URL, "confirmed");
  const vaultPda = web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
  const demoFeedPda = web3.PublicKey.findProgramAddressSync([Buffer.from("demo_feed"), ADMIN_PUBKEY.toBuffer()], PROGRAM_ID)[0];

  // Fetch an existing real market + settled market for realistic simulation
  const demoMarketId = 1796519999n;
  const demoMarketPda = web3.PublicKey.findProgramAddressSync([Buffer.from("market"), u64Le(demoMarketId)], PROGRAM_ID)[0];
  const existingSettledMarket = new web3.PublicKey("7T4myCMTaZg6kBj98nZDw3ts7DqWEcgUbuyXhP28qL3r");
  const posPda = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), existingSettledMarket.toBuffer(), ADMIN_PUBKEY.toBuffer()],
    PROGRAM_ID
  )[0];

  const expBuf = Buffer.alloc(4);
  expBuf.writeInt32LE(-8, 0);
  const nMinBuf = Buffer.alloc(4);
  nMinBuf.writeUInt32LE(12, 0);

  const createIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: false },
      { pubkey: demoMarketPda, isSigner: false, isWritable: true },
      { pubkey: ADMIN_PUBKEY, isSigner: true, isWritable: true },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([
      ixDisc("create_market"),
      u64Le(demoMarketId),
      PYTH_FEED.toBuffer(),
      PYTH_OWNER.toBuffer(),
      expBuf,
      i64Le(1796520000n),
      i64Le(1796520600n),
      u128Le(956243n),
      nMinBuf,
      Buffer.from([0]),
      i64Le(45n),
      i64Le(45n),
    ]),
  });

  const writeDemoIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: false },
      { pubkey: demoFeedPda, isSigner: false, isWritable: true },
      { pubkey: ADMIN_PUBKEY, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([
      ixDisc("write_demo_feed"),
      i64Le(5657000000n),
      expBuf,
      i64Le(Math.floor(Date.now() / 1000)),
      Buffer.from([1]),
    ]),
  });

  const postSampleIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: existingSettledMarket, isSigner: false, isWritable: true },
      { pubkey: PYTH_FEED, isSigner: false, isWritable: false },
    ],
    data: ixDisc("post_sample"),
  });

  const openPosData = Buffer.alloc(8 + 1 + 8);
  ixDisc("open_position").copy(openPosData, 0);
  openPosData.writeUInt8(0, 8);
  openPosData.writeBigUInt64LE(10_000_000n, 9);
  const openPosIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: existingSettledMarket, isSigner: false, isWritable: true },
      { pubkey: posPda, isSigner: false, isWritable: true },
      { pubkey: ADMIN_PUBKEY, isSigner: true, isWritable: true },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: openPosData,
  });

  const settleIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: existingSettledMarket, isSigner: false, isWritable: true },
    ],
    data: ixDisc("settle"),
  });

  const claimIx = new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: existingSettledMarket, isSigner: false, isWritable: true },
      { pubkey: posPda, isSigner: false, isWritable: true },
      { pubkey: ADMIN_PUBKEY, isSigner: true, isWritable: true },
    ],
    data: ixDisc("claim"),
  });

  const items = [
    ["create_market", createIx],
    ["write_demo_feed", writeDemoIx],
    ["post_sample", postSampleIx],
    ["open_position", openPosIx],
    ["settle", settleIx],
    ["claim", claimIx],
  ];

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  for (const [name, ix] of items) {
    const check = verifyAgainstIdl(name, ix.data, ix.keys);
    const sim = await simulateIx(connection, ADMIN_PUBKEY, ix, blockhash);
    console.log(JSON.stringify({ ...check, simErr: sim.err, logsTail: sim.logsTail }));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
