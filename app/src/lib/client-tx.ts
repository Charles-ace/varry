import * as web3 from "@solana/web3.js";

export const PROGRAM_ID = new web3.PublicKey("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");
export const DEVNET_RPC =
  typeof window !== "undefined" ? `${window.location.origin}/api/rpc` : "https://api.devnet.solana.com";

const BURNER_STORAGE_KEY = "varry_burner_keypair_v1";

// 8-byte Anchor discriminators from app/src/idl/varry.json
const DISC_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49]);
const DISC_CLAIM = Buffer.from([62, 198, 214, 193, 213, 159, 108, 210]);

export function getOrCreateBurnerKeypair(): web3.Keypair {
  const existing = typeof window !== "undefined" ? window.localStorage.getItem(BURNER_STORAGE_KEY) : null;
  if (existing) {
    try {
      const arr = JSON.parse(existing);
      return web3.Keypair.fromSecretKey(Uint8Array.from(arr));
    } catch {}
  }
  const kp = web3.Keypair.generate();
  if (typeof window !== "undefined") {
    window.localStorage.setItem(BURNER_STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
  }
  return kp;
}

export function getVaultPda(): web3.PublicKey {
  return web3.PublicKey.findProgramAddressSync([Buffer.from("vault")], PROGRAM_ID)[0];
}

export function getPositionPda(marketPda: web3.PublicKey, userPubkey: web3.PublicKey): web3.PublicKey {
  return web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), marketPda.toBuffer(), userPubkey.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function buildOpenPositionIx(
  marketPda: web3.PublicKey,
  userPubkey: web3.PublicKey,
  side: 0 | 1,
  sizeLamports: bigint
): web3.TransactionInstruction {
  const vaultPda = getVaultPda();
  const positionPda = getPositionPda(marketPda, userPubkey);

  const data = Buffer.alloc(8 + 1 + 8);
  DISC_OPEN_POSITION.copy(data, 0);
  data.writeUInt8(side, 8);
  data.writeBigUInt64LE(sizeLamports, 9);

  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: vaultPda, isSigner: false, isWritable: true },
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: positionPda, isSigner: false, isWritable: true },
      { pubkey: userPubkey, isSigner: true, isWritable: true },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildClaimIx(marketPda: web3.PublicKey, userPubkey: web3.PublicKey): web3.TransactionInstruction {
  const positionPda = getPositionPda(marketPda, userPubkey);
  return new web3.TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: marketPda, isSigner: false, isWritable: true },
      { pubkey: positionPda, isSigner: false, isWritable: true },
      { pubkey: userPubkey, isSigner: true, isWritable: true },
    ],
    data: DISC_CLAIM,
  });
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAddr(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

export const explorerAddress = explorerAddr;
export const getOrCreateBurner = getOrCreateBurnerKeypair;

export function resetBurner(): web3.Keypair {
  const kp = web3.Keypair.generate();
  if (typeof window !== "undefined") {
    window.localStorage.setItem(BURNER_STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
  }
  return kp;
}

export function lamportsToSol(lamports: number): string {
  return (lamports / 1e9).toFixed(4);
}

export async function buildOpenPositionTx(
  connection: web3.Connection,
  userPubkey: web3.PublicKey,
  marketPda: web3.PublicKey,
  side: 0 | 1,
  sizeLamports: bigint
): Promise<web3.Transaction> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new web3.Transaction({ feePayer: userPubkey, blockhash, lastValidBlockHeight });
  tx.add(buildOpenPositionIx(marketPda, userPubkey, side, sizeLamports));
  return tx;
}

export async function buildClaimTx(
  connection: web3.Connection,
  userPubkey: web3.PublicKey,
  marketPda: web3.PublicKey
): Promise<web3.Transaction> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new web3.Transaction({ feePayer: userPubkey, blockhash, lastValidBlockHeight });
  tx.add(buildClaimIx(marketPda, userPubkey));
  return tx;
}

export function plainClientError(err: any): string {
  const msg = String(err?.message || err || "Transaction failed");
  if (msg.includes("0x1775") || msg.includes("EpochAlreadyStarted")) return "Too late to join — this round has already started.";
  if (msg.includes("0x1774") || msg.includes("ExceedsMaxPositionSize")) return "Size exceeds the 0.1 SOL max per player.";
  if (msg.includes("0x1776") || msg.includes("ExceedsVaultSolvency")) return "House vault is at capacity for that size.";
  if (msg.includes("0x1783") || msg.includes("NotSettled")) return "Round is not settled yet. Click Settle first.";
  if (msg.includes("0x1784") || msg.includes("AlreadyClaimed")) return "Payout already claimed.";
  if (msg.includes("insufficient lamports") || msg.includes("0x1")) return "Not enough devnet SOL in your practice wallet. Click Top up SOL.";
  return msg;
}
