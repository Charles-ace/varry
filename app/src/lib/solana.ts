import * as web3 from "@solana/web3.js";
import crypto from "crypto";

export const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
export const PYTH_FEED = new web3.PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
export const PYTH_OWNER = new web3.PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const STRIKE_K = 956243n;
export const DEMO_STRIKE_K = 1471782n;

let lastSendMs = 0;
let sendQueue: Promise<any> = Promise.resolve();

export async function withRetry429<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  let delay = 600;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err: any) {
      const msg = String(err?.message || err);
      const is429 = msg.includes("429") || msg.includes("Too Many Requests") || msg.includes("rate limit");
      if (!is429 || i >= retries) throw err;
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
}

export async function spacedSend<T>(fn: () => Promise<T>): Promise<T> {
  const run = sendQueue.then(async () => {
    const wait = 1150 - (Date.now() - lastSendMs);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await withRetry429(fn);
    } finally {
      lastSendMs = Date.now();
    }
  });
  sendQueue = run.catch(() => {});
  return run;
}

export function getAdminKeypair(): web3.Keypair {
  const raw = process.env.ADMIN_KEYPAIR;
  if (!raw) throw new Error("Server misconfigured: ADMIN_KEYPAIR not set");
  const arr = JSON.parse(raw);
  return web3.Keypair.fromSecretKey(Uint8Array.from(arr));
}

export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

export function getRpcUrl(): string {
  return process.env.RPC_URL || PUBLIC_DEVNET_RPC;
}

export async function rpcFetchWithFallback(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const primaryUrl = getRpcUrl();
  const res = await fetch(input, init);
  if (res.status === 429 && primaryUrl !== PUBLIC_DEVNET_RPC) {
    console.warn("Primary RPC_URL returned 429; falling back to public devnet RPC.");
    return fetch(PUBLIC_DEVNET_RPC, init);
  }
  return res;
}

export function getServerContext() {
  const connection = new web3.Connection(getRpcUrl(), {
    commitment: "confirmed",
    fetch: rpcFetchWithFallback,
  });
  const admin = getAdminKeypair();
  return { connection, admin };
}

function ixDisc(name: string): Buffer {
  return crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function accDisc(name: string): Buffer {
  return crypto.createHash("sha256").update(`account:${name}`).digest().subarray(0, 8);
}

const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function toBase58(bytes: Uint8Array): string {
  let digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += B58_ALPHABET[digits[i]];
  return out;
}

export function u64Le(n: number | bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(n), 0);
  return buf;
}

export function i64Le(n: number | bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64LE(BigInt(n), 0);
  return buf;
}

export function u128Le(n: number | bigint): Buffer {
  const v = BigInt(n);
  const buf = Buffer.alloc(16);
  buf.writeBigUInt64LE(v & 0xffff_ffff_ffff_ffffn, 0);
  buf.writeBigUInt64LE(v >> 64n, 8);
  return buf;
}

function readU128Le(buf: Buffer, offset: number): bigint {
  const lo = buf.readBigUInt64LE(offset);
  const hi = buf.readBigUInt64LE(offset + 8);
  return lo + (hi << 64n);
}

export function getVaultPda(): web3.PublicKey {
  return web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
}

export function getDemoFeedPda(adminPubkey: web3.PublicKey): web3.PublicKey {
  return web3.PublicKey.findProgramAddressSync([Buffer.from("demo_feed"), adminPubkey.toBuffer()], PROGRAM_ID)[0];
}

export function getMarketPda(marketId: number | bigint): web3.PublicKey {
  return web3.PublicKey.findProgramAddressSync([Buffer.from("market"), u64Le(marketId)], PROGRAM_ID)[0];
}

export async function getChainTime(connection: web3.Connection): Promise<number> {
  try {
    const slot = await connection.getSlot("confirmed");
    const t = await connection.getBlockTime(slot);
    if (t !== null) return t;
  } catch {}
  return Math.floor(Date.now() / 1000);
}

export interface SerializedMarket {
  marketPda: string;
  marketId: string;
  feedAccount: string;
  expectedOwner: string;
  expectedExponent: number;
  epochStart: number;
  epochEnd: number;
  strikeK: string;
  nMin: number;
  isDemo: boolean;
  sampleCount: number;
  returnsCount: number;
  lastPrice: string;
  lastPublishTime: number;
  firstPublishTime: number;
  hasSample: boolean;
  runningRv: string;
  rv: string;
  isVoid: boolean;
  isSettled: boolean;
  totalLongSize: string;
  totalShortSize: string;
  positionCount: number;
  maxAgeSec: number;
  maxGapSec: number;
}

export function decodeMarket(pubkey: web3.PublicKey, data: Buffer): SerializedMarket {
  const marketId = data.readBigUInt64LE(8);
  const feedAccount = new web3.PublicKey(data.subarray(48, 80));
  const expectedOwner = new web3.PublicKey(data.subarray(80, 112));
  const expectedExponent = data.readInt32LE(112);
  const epochStart = Number(data.readBigInt64LE(116));
  const epochEnd = Number(data.readBigInt64LE(124));
  const strikeK = readU128Le(data, 132);
  const nMin = data.readUInt32LE(148);
  const isDemo = data[152] !== 0;
  const sampleCount = data.readUInt32LE(153);
  const lastPrice = data.readBigInt64LE(157);
  const lastPublishTime = Number(data.readBigInt64LE(165));
  const hasSample = data[173] !== 0;
  const sumRSq = readU128Le(data, 174);
  const rv = readU128Le(data, 190);
  const isVoid = data[206] !== 0;
  const isSettled = data[207] !== 0;
  const totalLongSize = data.readBigUInt64LE(208);
  const totalShortSize = data.readBigUInt64LE(216);
  const maxAgeSec = Number(data.readBigInt64LE(232));
  const maxGapSec = Number(data.readBigInt64LE(240));
  const firstPublishTime = Number(data.readBigInt64LE(248));
  const positionCount = data.readUInt32LE(256);

  const n = Math.max(0, sampleCount - 1);
  const runningRv = n > 0 ? (sumRSq / BigInt(n)).toString() : "0";

  return {
    marketPda: pubkey.toBase58(),
    marketId: marketId.toString(),
    feedAccount: feedAccount.toBase58(),
    expectedOwner: expectedOwner.toBase58(),
    expectedExponent,
    epochStart,
    epochEnd,
    strikeK: strikeK.toString(),
    nMin,
    isDemo,
    sampleCount,
    returnsCount: n,
    lastPrice: lastPrice.toString(),
    lastPublishTime,
    firstPublishTime,
    hasSample,
    runningRv,
    rv: rv.toString(),
    isVoid,
    isSettled,
    totalLongSize: totalLongSize.toString(),
    totalShortSize: totalShortSize.toString(),
    positionCount,
    maxAgeSec,
    maxGapSec,
  };
}

export async function fetchMarket(connection: web3.Connection, marketPda: web3.PublicKey): Promise<SerializedMarket> {
  const info = await connection.getAccountInfo(marketPda, "confirmed");
  if (!info) throw new Error("Market account not found on devnet.");
  return decodeMarket(marketPda, Buffer.from(info.data));
}

export async function fetchAllRealMarkets(connection: web3.Connection): Promise<SerializedMarket[]> {
  const discB58 = toBase58(accDisc("Market"));
  const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
    commitment: "confirmed",
    filters: [
      { dataSize: 261 },
      { memcmp: { offset: 0, bytes: discB58 } },
      { memcmp: { offset: 152, bytes: "1" } }, // is_demo = false (0x00)
    ],
  });
  return accounts
    .map((a) => decodeMarket(a.pubkey, Buffer.from(a.account.data)))
    .sort((a, b) => b.epochStart - a.epochStart);
}

export async function fetchActiveDemoMarketCount(connection: web3.Connection, nowSec: number): Promise<number> {
  const discB58 = toBase58(accDisc("Market"));
  const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
    commitment: "confirmed",
    filters: [
      { dataSize: 261 },
      { memcmp: { offset: 0, bytes: discB58 } },
      { memcmp: { offset: 152, bytes: "2" } }, // is_demo = true (0x01)
      { memcmp: { offset: 207, bytes: "1" } }, // is_settled = false (0x00)
    ],
  });
  let active = 0;
  for (const a of accounts) {
    const data = Buffer.from(a.account.data);
    const epochEnd = Number(data.readBigInt64LE(124));
    const maxAgeSec = Number(data.readBigInt64LE(232));
    if (nowSec < epochEnd + maxAgeSec + 60) {
      active++;
    }
  }
  return active;
}

export interface SerializedPosition {
  positionPda: string;
  marketPda: string;
  owner: string;
  side: 0 | 1;
  size: string;
  collateral: string;
  claimed: boolean;
}

export function decodePosition(pubkey: web3.PublicKey, data: Buffer): SerializedPosition {
  return {
    positionPda: pubkey.toBase58(),
    marketPda: new web3.PublicKey(data.subarray(8, 40)).toBase58(),
    owner: new web3.PublicKey(data.subarray(40, 72)).toBase58(),
    side: data[72] === 1 ? 1 : 0,
    size: data.readBigUInt64LE(73).toString(),
    collateral: data.readBigUInt64LE(81).toString(),
    claimed: data[89] !== 0,
  };
}

export async function fetchPositionsByOwner(
  connection: web3.Connection,
  owner: web3.PublicKey
): Promise<SerializedPosition[]> {
  const discB58 = toBase58(accDisc("Position"));
  const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
    commitment: "confirmed",
    filters: [
      { dataSize: 91 },
      { memcmp: { offset: 0, bytes: discB58 } },
      { memcmp: { offset: 40, bytes: owner.toBase58() } },
    ],
  });
  return accounts.map((a) => decodePosition(a.pubkey, Buffer.from(a.account.data)));
}

export function buildCreateMarketIx(params: {
  vaultPda: web3.PublicKey;
  marketPda: web3.PublicKey;
  admin: web3.PublicKey;
  marketId: number | bigint;
  feedAccount: web3.PublicKey;
  expectedOwner: web3.PublicKey;
  expectedExponent: number;
  epochStart: number;
  epochEnd: number;
  strikeK: bigint;
  nMin: number;
  isDemo: boolean;
  maxAgeSec: number;
  maxGapSec: number;
}): web3.TransactionInstruction {
  const expBuf = Buffer.alloc(4);
  expBuf.writeInt32LE(params.expectedExponent, 0);
  const nMinBuf = Buffer.alloc(4);
  nMinBuf.writeUInt32LE(params.nMin, 0);
  const demoBuf = Buffer.from([params.isDemo ? 1 : 0]);

  const data = Buffer.concat([
    ixDisc("create_market"),
    u64Le(params.marketId),
    params.feedAccount.toBuffer(),
    params.expectedOwner.toBuffer(),
    expBuf,
    i64Le(params.epochStart),
    i64Le(params.epochEnd),
    u128Le(params.strikeK),
    nMinBuf,
    demoBuf,
    i64Le(params.maxAgeSec),
    i64Le(params.maxGapSec),
  ]);

  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: params.vaultPda, isSigner: false, isWritable: false },
      { pubkey: params.marketPda, isSigner: false, isWritable: true },
      { pubkey: params.admin, isSigner: true, isWritable: true },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildWriteDemoFeedIx(params: {
  vaultPda: web3.PublicKey;
  demoFeedPda: web3.PublicKey;
  admin: web3.PublicKey;
  price: bigint;
  exponent: number;
  publishTime: number;
  verificationLevel?: number;
}): web3.TransactionInstruction {
  const expBuf = Buffer.alloc(4);
  expBuf.writeInt32LE(params.exponent, 0);
  const verBuf = Buffer.from([params.verificationLevel ?? 1]);
  const data = Buffer.concat([
    ixDisc("write_demo_feed"),
    i64Le(params.price),
    expBuf,
    i64Le(params.publishTime),
    verBuf,
  ]);
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: params.vaultPda, isSigner: false, isWritable: false },
      { pubkey: params.demoFeedPda, isSigner: false, isWritable: true },
      { pubkey: params.admin, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export function buildPostSampleIx(params: {
  marketPda: web3.PublicKey;
  feedAccount: web3.PublicKey;
}): web3.TransactionInstruction {
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: params.marketPda, isSigner: false, isWritable: true },
      { pubkey: params.feedAccount, isSigner: false, isWritable: false },
    ],
    data: ixDisc("post_sample"),
  });
}

export function buildSettleIx(params: {
  vaultPda: web3.PublicKey;
  marketPda: web3.PublicKey;
}): web3.TransactionInstruction {
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: params.vaultPda, isSigner: false, isWritable: true },
      { pubkey: params.marketPda, isSigner: false, isWritable: true },
    ],
    data: ixDisc("settle"),
  });
}

async function confirmByHttpPolling(connection: web3.Connection, sig: string): Promise<void> {
  for (let i = 0; i < 35; i++) {
    const res = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
    const st = res?.value?.[0];
    if (st?.err) throw new Error(`Transaction failed: ${JSON.stringify(st.err)}`);
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error(`Signature ${sig} timed out waiting for confirmation`);
}

export async function sendAdminInstructions(
  connection: web3.Connection,
  admin: web3.Keypair,
  instructions: web3.TransactionInstruction[]
): Promise<string> {
  return spacedSend(async () => {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        const tx = new web3.Transaction({
          feePayer: admin.publicKey,
          blockhash,
          lastValidBlockHeight,
        });
        for (const ix of instructions) tx.add(ix);
        tx.sign(admin);
        const sig = await connection.sendRawTransaction(tx.serialize());
        await confirmByHttpPolling(connection, sig);
        return sig;
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || err || "");
        const retryable =
          msg.includes("Blockhash not found") ||
          msg.includes("429") ||
          msg.includes("Too Many Requests");
        if (!retryable || attempt >= 2) throw err;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw lastErr;
  });
}

export function demoSeededPriceStep(lastPrice: bigint, marketPda: string, sampleCount: number): bigint {
  // Server-secret HMAC so clients cannot predict future ticks, deterministic per marketPda + sampleCount.
  const secret = process.env.ADMIN_KEYPAIR || "varry-local-fallback";
  const regimeHash = crypto.createHmac("sha256", secret).update(`regime:${marketPda}`).digest();
  const regimeMinBps = 4 + (regimeHash.readUInt16BE(0) % 7); // 4..10 bps floor
  const regimeSpanBps = 6 + (regimeHash.readUInt16BE(2) % 9); // 6..14 bps span

  const h = crypto.createHmac("sha256", secret).update(`tick:${marketPda}:${sampleCount}`).digest();
  const u = h.readUInt16BE(0);
  const dir = (u & 1) === 0 ? 1n : -1n;
  const magBps = BigInt(regimeMinBps + (u % regimeSpanBps));
  const delta = (lastPrice * magBps * dir) / 10_000n;
  const next = lastPrice + delta;
  return next > 1_000_000n ? next : lastPrice;
}

export function plainError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("EpochAlreadyStarted")) return "Joining is closed because the round already started.";
  if (raw.includes("EpochNotEnded")) return "This round is still running. Wait for the countdown to finish.";
  if (raw.includes("AlreadySettled")) return "This round is already settled.";
  if (raw.includes("ExceedsVaultSolvency")) return "The practice vault does not have enough reserve for that bet size.";
  if (raw.includes("ExceedsMaxPositionSize")) return "Maximum size is 0.1 SOL per player.";
  if (raw.includes("StaleSample")) return "The latest price update is too old. Waiting for a fresh price.";
  if (raw.includes("NonIncreasingPublishTime")) return "Waiting for a newer price update from the feed.";
  if (raw.includes("OutsideEpochWindow")) return "Waiting for the round window to open.";
  if (raw.includes("429") || raw.includes("Too Many Requests")) return "Devnet is busy right now. Retrying shortly.";
  return raw;
}
