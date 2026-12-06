"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as web3 from "@solana/web3.js";
import { BrandMark } from "@/components/Navbar";
import {
  DEVNET_RPC,
  buildClaimTx,
  buildOpenPositionTx,
  explorerAddress,
  explorerTx,
  getOrCreateBurner,
  getPositionPda,
  lamportsToSol,
  resetBurner,
} from "@/lib/client-tx";

type RealHealth =
  | "upcoming"
  | "running-healthy"
  | "running-at-risk"
  | "void-bound"
  | "settled"
  | "void";

interface MarketState {
  marketPda: string;
  marketId: string;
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
  health?: RealHealth;
  reason?: string;
}

interface TickPoint {
  t: number;
  priceUsd: number;
  swing: number;
}

interface TxLinkItem {
  label: string;
  sig: string;
}

interface MyGameItem {
  positionPda: string;
  marketPda: string;
  side: 0 | 1;
  size: string;
  collateral: string;
  claimed: boolean;
  status: "upcoming" | "running" | "settled" | "void";
  market: MarketState;
}

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(res.ok ? "Unexpected non-JSON response from server." : `Server error (${res.status}). Please retry.`);
  }
  if (!res.ok || data?.error) {
    const err: any = new Error(data?.error || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

function friendlyError(e: any, fallback: string): string {
  const msg = String(e?.message || e || "");
  if (
    msg.includes("Failed to fetch") ||
    msg.includes("NetworkError") ||
    msg.includes("Load failed") ||
    msg.includes("ERR_INTERNET_DISCONNECTED") ||
    msg.includes("fetch failed")
  ) {
    return "Connection lost. Check your internet and try again.";
  }
  return msg || fallback;
}

function fmtPrice(raw: string): string {
  const n = Number(raw);
  if (!n) return "$—";
  return `$${(n / 1e8).toFixed(2)}`;
}

function fmtSec(s: number): string {
  const clamped = Math.max(0, Math.floor(s));
  const m = Math.floor(clamped / 60);
  const r = clamped % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function swingScore(rvStr: string): string {
  const n = Number(rvStr);
  if (!Number.isFinite(n) || n <= 0) return "0";
  return n.toLocaleString("en-US");
}

function healthBadge(health?: RealHealth): { label: string; cls: string } {
  switch (health) {
    case "upcoming":
      return { label: "UPCOMING (JOINABLE)", cls: "pill-sky" };
    case "running-healthy":
      return { label: "RUNNING HEALTHY", cls: "pill-mint" };
    case "running-at-risk":
      return { label: "RUNNING AT RISK", cls: "pill-butter" };
    case "void-bound":
      return { label: "VOID-BOUND (REFUNDING)", cls: "pill-blush" };
    case "settled":
      return { label: "SETTLED", cls: "pill-mint" };
    case "void":
      return { label: "VOID (REFUNDED)", cls: "pill-blush" };
    default:
      return { label: "LOADING", cls: "pill-lavender" };
  }
}

function MiniPriceChart({ points }: { points: TickPoint[] }) {
  if (points.length < 2) {
    return (
      <div
        className="chart-frame"
        style={{
          height: 148,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#666",
          fontSize: 14,
        }}
      >
        Waiting for price ticks...
      </div>
    );
  }
  const prices = points.map((p) => p.priceUsd);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(0.0001, max - min);
  const w = 520;
  const h = 120;
  const coords = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * (w - 20) + 10;
      const y = h - 10 - ((p.priceUsd - min) / span) * (h - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="chart-frame">
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 120, display: "block" }}>
        <polyline fill="none" stroke="#1d1d1d" strokeWidth="2.5" strokeLinejoin="round" points={coords} />
        {points.map((p, i) => {
          const x = (i / (points.length - 1)) * (w - 20) + 10;
          const y = h - 10 - ((p.priceUsd - min) / span) * (h - 20);
          return <circle key={i} cx={x} cy={y} r="3.5" fill="#e3e3ff" stroke="#1d1d1d" strokeWidth="1.5" />;
        })}
      </svg>
      <div
        style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#555", marginTop: 6 }}
        className="tnum"
      >
        <span>Low: ${min.toFixed(2)}</span>
        <span>Latest: ${prices[prices.length - 1].toFixed(2)}</span>
        <span>High: ${max.toFixed(2)}</span>
      </div>
    </div>
  );
}

export default function AppConsolePage() {
  const connection = useMemo(() => new web3.Connection(DEVNET_RPC, "confirmed"), []);

  // Wallet state
  const [burner, setBurner] = useState<web3.Keypair | null>(null);
  const [extPubkey, setExtPubkey] = useState<web3.PublicKey | null>(null);
  const [walletBal, setWalletBal] = useState<number>(0);
  const [dripBusy, setDripBusy] = useState(false);
  const [walletMsg, setWalletMsg] = useState<string>("");
  const [dripTx, setDripTx] = useState<string | null>(null);
  const [faucetLow, setFaucetLow] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [prefundState, setPrefundState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [prefundSec, setPrefundSec] = useState<string | null>(null);
  const prefundAttemptedFor = useRef<string>("");

  const activePubkeyStr = extPubkey ? extPubkey.toBase58() : burner ? burner.publicKey.toBase58() : "";
  const activePubkey = useMemo(
    () => (activePubkeyStr ? new web3.PublicKey(activePubkeyStr) : null),
    [activePubkeyStr]
  );

  const refreshBalance = useCallback(async (): Promise<number | null> => {
    if (!activePubkey) return null;
    try {
      const bal = await connection.getBalance(activePubkey, "confirmed");
      setWalletBal(bal);
      return bal;
    } catch {
      return null;
    }
  }, [activePubkey, connection]);

  useEffect(() => {
    const kp = getOrCreateBurner();
    setBurner(kp);
  }, []);

  useEffect(() => {
    refreshBalance();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      refreshBalance();
    }, 20000);
    const onVis = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        refreshBalance();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVis);
    }
    return () => {
      clearInterval(id);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVis);
      }
    };
  }, [refreshBalance]);

  const confirmByPolling = useCallback(
    async (sig: string) => {
      for (let i = 0; i < 25; i++) {
        const res = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
        const st = res?.value?.[0];
        if (st?.err) throw new Error(`Transaction failed: ${JSON.stringify(st.err)}`);
        if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
        await new Promise((r) => setTimeout(r, 1200));
      }
      throw new Error(`Transaction timed out waiting for confirmation (${sig}).`);
    },
    [connection]
  );

  const signAndSend = useCallback(
    async (tx: web3.Transaction): Promise<string> => {
      if (extPubkey && typeof window !== "undefined") {
        const provider = (window as any).solana || (window as any).solflare;
        if (!provider) throw new Error("Browser wallet disconnected.");
        const signed = await provider.signTransaction(tx);
        const sig = await connection.sendRawTransaction(signed.serialize());
        await confirmByPolling(sig);
        return sig;
      }
      if (!burner) throw new Error("Practice wallet not ready.");
      tx.sign(burner);
      const sig = await connection.sendRawTransaction(tx.serialize());
      await confirmByPolling(sig);
      return sig;
    },
    [burner, confirmByPolling, connection, extPubkey]
  );

  const handleConnectWallet = async () => {
    try {
      const provider = (window as any).solana || (window as any).solflare;
      if (!provider) {
        setWalletMsg("No Phantom/Solflare wallet found. Using your built-in practice wallet.");
        return;
      }
      const resp = await provider.connect();
      setExtPubkey(new web3.PublicKey(resp.publicKey.toString()));
      setWalletMsg("Connected external Devnet wallet.");
    } catch (e: any) {
      setWalletMsg(e?.message || "Wallet connect cancelled.");
    }
  };

  // Clock ticker
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  // ================= FAST DEMO STATE =================
  const [demoSide, setDemoSide] = useState<0 | 1>(0);
  const [demoSizeSol, setDemoSizeSol] = useState("0.01");
  const [demoMarket, setDemoMarket] = useState<MarketState | null>(null);
  const [demoTicks, setDemoTicks] = useState<TickPoint[]>([]);
  const [demoTxs, setDemoTxs] = useState<TxLinkItem[]>([]);
  const [demoJoined, setDemoJoined] = useState(false);
  const [demoClaimed, setDemoClaimed] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoBusyError, setDemoBusyError] = useState(false);
  const [demoNeedTopUp, setDemoNeedTopUp] = useState(false);
  const [demoMsg, setDemoMsg] = useState("");
  const [skipDemoTicks, setSkipDemoTicks] = useState(false);
  const demoTickLock = useRef(false);

  const parsedDemoSize = Math.min(0.05, Math.max(0.001, Number(demoSizeSol) || 0.01));
  const dripPreviewSol = ((demoSide === 1 ? parsedDemoSize * 3 : parsedDemoSize) + 0.0025).toFixed(4);

  const handleDrip = async () => {
    if (!activePubkey || dripBusy) return;
    setDripBusy(true);
    setWalletMsg("");
    try {
      const sizeLamports = Math.round(parsedDemoSize * 1e9);
      const data = await fetchJson("/api/drip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pubkey: activePubkey.toBase58(),
          side: demoSide,
          sizeLamports,
        }),
      });
      if (data.tx) setDripTx(data.tx);
      setFaucetLow(false);
      setDemoNeedTopUp(false);
      setPrefundState("ready");
      setWalletMsg(data.message || "Practice wallet funded!");
      await refreshBalance();
    } catch (e: any) {
      if (e?.data?.lowFaucet || String(e?.message || "").includes("Rate limit")) setFaucetLow(true);
      setPrefundState("error");
      setWalletMsg(friendlyError(e, "Top-up failed. Please retry or use faucet.solana.com."));
    } finally {
      setDripBusy(false);
    }
  };

  // Auto pre-fund new 0-balance practice wallets in the background on load
  useEffect(() => {
    if (!activePubkey || extPubkey) return;
    const addr = activePubkey.toBase58();
    if (prefundAttemptedFor.current === addr) return;
    prefundAttemptedFor.current = addr;

    let cancelled = false;
    (async () => {
      const t0 = Date.now();
      const bal = await refreshBalance();
      if (cancelled || bal === null || bal >= 12_200_000) {
        if (!cancelled && bal !== null && bal >= 12_200_000) setPrefundState("ready");
        return;
      }
      setPrefundState("loading");
      setWalletMsg("Getting your practice coins ready...");
      try {
        const data = await fetchJson("/api/drip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pubkey: addr, side: 1, sizeLamports: 10_000_000 }),
        });
        if (cancelled) return;
        if (data.tx) setDripTx(data.tx);
        await refreshBalance();
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        setPrefundSec(elapsed);
        setPrefundState("ready");
        setWalletMsg(`Practice coins ready! (${elapsed}s)`);
      } catch (e: any) {
        if (cancelled) return;
        if (e?.data?.lowFaucet) setFaucetLow(true);
        setPrefundState("error");
        setWalletMsg(e?.message || "Could not auto-fund practice wallet.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activePubkey, extPubkey, refreshBalance]);

  const handleNewPracticeWallet = () => {
    const hasUnclaimed = myGames.some((g) => !g.claimed && (g.status === "settled" || g.status === "void"));
    if (hasUnclaimed) {
      setWalletMsg("Claim first before creating a new wallet.");
      return;
    }
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        "Create a new practice wallet? Any unclaimed payouts or remaining practice SOL in this wallet will be lost unless you copy its key first."
      )
    ) {
      return;
    }
    const kp = resetBurner();
    try {
      localStorage.removeItem("varry_active_demo_pda");
    } catch {}
    setDemoMarket(null);
    setDemoJoined(false);
    setDemoClaimed(false);
    setExtPubkey(null);
    setBurner(kp);
    setWalletBal(0);
    setDripTx(null);
    setPrefundState("idle");
    setPrefundSec(null);
    prefundAttemptedFor.current = "";
    setWalletMsg("Generated a fresh 0.0000 SOL practice wallet.");
  };

  const handleCopyWalletKey = async () => {
    if (!burner || extPubkey) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        "Practice wallet only (Devnet play SOL). Never reuse this key on mainnet or with real funds. Copy secret key to clipboard?"
      )
    ) {
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(Array.from(burner.secretKey)));
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    } catch {}
  };

  const handleCopyAddress = async () => {
    if (!activePubkey) return;
    try {
      await navigator.clipboard.writeText(activePubkey.toBase58());
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 2000);
    } catch {}
  };

  const pushDemoPoint = (m: MarketState) => {
    if (!m.hasSample) return;
    const priceUsd = Number(m.lastPrice) / 1e8;
    const swing = Number(m.isSettled ? m.rv : m.runningRv);
    setDemoTicks((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].t === m.lastPublishTime) return prev;
      return [...prev, { t: m.lastPublishTime, priceUsd, swing }];
    });
  };

  const handleStartDemo = async () => {
    if (!activePubkey || demoBusy) return;
    const sizeNum = Number(demoSizeSol);
    if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > 0.05) {
      setDemoMsg("Pick a size between 0.001 and 0.05 SOL.");
      return;
    }
    const sizeLamports = BigInt(Math.round(sizeNum * 1e9));
    const needed = demoSide === 0 ? sizeLamports : sizeLamports * 3n;
    if (BigInt(walletBal) < needed + 1_800_000n) {
      setDemoNeedTopUp(true);
      setDemoMsg("Not enough practice SOL for this game. Tap Top up to add what you need.");
      return;
    }

    setDemoBusy(true);
    setDemoBusyError(false);
    setDemoNeedTopUp(false);
    setDemoTicks([]);
    setDemoTxs([]);
    setDemoJoined(false);
    setDemoClaimed(false);

    const runCreateAndJoin = async (isRetry: boolean): Promise<void> => {
      setDemoMsg(
        isRetry
          ? "The network was slow, starting a fresh round..."
          : "Creating 90-second demo round on Devnet..."
      );
      const cData = await fetchJson("/api/demo/create", { method: "POST" });
      const m: MarketState = cData.market;
      setDemoMarket(m);
      try {
        localStorage.setItem("varry_active_demo_pda", m.marketPda);
      } catch {}
      setDemoTxs((prev) => [...prev, { label: isRetry ? "Create Fresh Round" : "Create Demo Round", sig: cData.tx }]);

      setDemoMsg("Joining round from your practice wallet...");
      try {
        const tx = await buildOpenPositionTx(
          connection,
          activePubkey,
          new web3.PublicKey(m.marketPda),
          demoSide,
          sizeLamports
        );
        const joinSig = await signAndSend(tx);
        setDemoTxs((prev) => [...prev, { label: `Join ${demoSide === 0 ? "Long Wild" : "Short Wild"}`, sig: joinSig }]);
        setDemoJoined(true);
        setDemoMsg("Joined! Keep this tab open and visible while ticks run.");
        await Promise.all([refreshBalance(), loadMyGames()]);
      } catch (joinErr: any) {
        const msg = String(joinErr?.message || joinErr || "");
        if (!isRetry && (msg.includes("EpochAlreadyStarted") || msg.includes("0x1775"))) {
          await runCreateAndJoin(true);
          return;
        }
        throw joinErr;
      }
    };

    try {
      await runCreateAndJoin(false);
    } catch (e: any) {
      if (e?.data?.busy || String(e?.message || "").includes("demo is busy")) {
        setDemoBusyError(true);
      }
      setDemoMsg(friendlyError(e, "Could not start demo round. Please try again."));
    } finally {
      setDemoBusy(false);
    }
  };

  useEffect(() => {
    if (!demoMarket || demoMarket.isSettled || skipDemoTicks) return;
    const id = setInterval(async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (demoTickLock.current || skipDemoTicks) return;
      const now = Math.floor(Date.now() / 1000);
      if (now < demoMarket.epochStart || now >= demoMarket.epochEnd) return;
      demoTickLock.current = true;
      try {
        const d = await fetchJson("/api/demo/tick", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ marketPda: demoMarket.marketPda }),
        });
        if (d.market) {
          setDemoMarket(d.market);
          pushDemoPoint(d.market);
        }
        if (d.tx) {
          setDemoTxs((prev) => [...prev, { label: `Tick #${d.market?.sampleCount ?? ""}`, sig: d.tx }]);
        }
      } catch {} finally {
        demoTickLock.current = false;
      }
    }, 4500);
    return () => clearInterval(id);
  }, [demoMarket, skipDemoTicks]);

  const handleSettleDemo = async () => {
    if (!demoMarket || demoBusy) return;
    setDemoBusy(true);
    setDemoMsg("Settling demo round...");
    try {
      const d = await fetchJson("/api/demo/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ marketPda: demoMarket.marketPda }),
      });
      setDemoMarket(d.market);
      if (d.tx) setDemoTxs((prev) => [...prev, { label: "Settle Demo", sig: d.tx }]);
      setDemoMsg(
        d.market.isVoid
          ? "Game cancelled, everyone got their money back."
          : "Round settled! Click Claim to collect your payout."
      );
      await loadMyGames();
    } catch (e: any) {
      setDemoMsg(friendlyError(e, "Settle failed. Please try again."));
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClaimDemo = async () => {
    if (!demoMarket || !activePubkey || demoBusy) return;
    setDemoBusy(true);
    setDemoMsg("Claiming payout...");
    try {
      const tx = await buildClaimTx(connection, activePubkey, new web3.PublicKey(demoMarket.marketPda));
      const sig = await signAndSend(tx);
      setDemoClaimed(true);
      try {
        localStorage.removeItem("varry_active_demo_pda");
      } catch {}
      setDemoTxs((prev) => [...prev, { label: "Claim Payout", sig }]);
      setDemoMsg("Payout claimed to your practice wallet!");
      await Promise.all([refreshBalance(), loadMyGames()]);
    } catch (e: any) {
      setDemoMsg(friendlyError(e, "Claim failed. Please try again."));
    } finally {
      setDemoBusy(false);
    }
  };

  // ================= REAL MODE STATE =================
  const [realMarket, setRealMarket] = useState<MarketState | null>(null);
  const [pastReal, setPastReal] = useState<MarketState[]>([]);
  const [evidenceEpoch1, setEvidenceEpoch1] = useState<any>(null);
  const [realSizeSol, setRealSizeSol] = useState("0.01");
  const [realJoined, setRealJoined] = useState(false);
  const [realClaimed, setRealClaimed] = useState(false);
  const [realTxs, setRealTxs] = useState<TxLinkItem[]>([]);
  const [realMsg, setRealMsg] = useState("");
  const [realBusy, setRealBusy] = useState(false);
  const [realError, setRealError] = useState("");
  const [priceDiffersFromMarket, setPriceDiffersFromMarket] = useState(false);
  const [pythPriceQuote, setPythPriceQuote] = useState<number | null>(null);
  const [marketPriceQuote, setMarketPriceQuote] = useState<number | null>(null);
  const [createBlockedReason, setCreateBlockedReason] = useState<string | null>(null);
  const [realDismissed, setRealDismissed] = useState(false);
  const [myGames, setMyGames] = useState<MyGameItem[]>([]);
  const [myGamesBusy, setMyGamesBusy] = useState(false);
  const [claimingPda, setClaimingPda] = useState<string | null>(null);
  const realCrankLock = useRef(false);

  const loadMyGames = useCallback(async () => {
    if (!activePubkey) return;
    setMyGamesBusy(true);
    try {
      const d = await fetchJson(`/api/positions?owner=${activePubkey.toBase58()}`);
      const games: MyGameItem[] = d.games || [];
      setMyGames(games);
      const savedDemoPda = typeof window !== "undefined" ? localStorage.getItem("varry_active_demo_pda") : null;
      const activeDemo =
        games.find((g) => g.market.isDemo && g.marketPda === savedDemoPda && !g.claimed) ||
        games.find((g) => g.market.isDemo && !g.claimed);
      if (activeDemo) {
        setDemoMarket((prev) => prev ?? activeDemo.market);
        setDemoJoined(true);
        setDemoClaimed(activeDemo.claimed);
      }
    } catch {} finally {
      setMyGamesBusy(false);
    }
  }, [activePubkey]);

  useEffect(() => {
    loadMyGames();
  }, [loadMyGames]);

  const loadRealStatus = useCallback(async (forceAdvance = false) => {
    try {
      const d = await fetchJson("/api/real/status");
      setRealError("");
      setRealMarket((prev) => {
        if (!forceAdvance && prev && realJoined && prev.isSettled && !realClaimed && !realDismissed) {
          return prev;
        }
        return d.current;
      });
      setPastReal(d.past || []);
      setEvidenceEpoch1(d.evidenceEpoch1 || null);
      if (typeof d.faucetLow === "boolean") setFaucetLow(d.faucetLow);
      setPriceDiffersFromMarket(Boolean(d.priceDiffersFromMarket));
      setPythPriceQuote(d.pythPriceUsd ?? null);
      setMarketPriceQuote(d.marketPriceUsd ?? null);
      setCreateBlockedReason(d.createBlockedReason ?? null);
      if (d.createTx) {
        setRealTxs((prev) =>
          prev.some((x) => x.sig === d.createTx) ? prev : [...prev, { label: "Create Real Epoch", sig: d.createTx }]
        );
      }
    } catch (e: any) {
      setRealError(e?.message || "Could not load live Pyth round.");
    }
  }, [realJoined, realClaimed, realDismissed]);

  useEffect(() => {
    loadRealStatus();
  }, [loadRealStatus]);

  useEffect(() => {
    if (!realMarket || !activePubkey) return;
    const posPda = getPositionPda(new web3.PublicKey(realMarket.marketPda), activePubkey);
    connection
      .getAccountInfo(posPda, "confirmed")
      .then((info) => {
        setRealJoined(Boolean(info));
      })
      .catch(() => {});
  }, [realMarket?.marketPda, activePubkey, connection]);

  useEffect(() => {
    if (!realMarket || realMarket.isSettled) return;
    const runCrank = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (realCrankLock.current) return;
      realCrankLock.current = true;
      try {
        const d = await fetchJson("/api/real/crank", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ marketPda: realMarket.marketPda }),
        });
        if (d.market) {
          setRealMarket((prev) => (prev ? { ...prev, ...d.market } : d.market));
        }
        if (d.tx) {
          setRealTxs((prev) => [
            ...prev,
            { label: d.settled ? "Settle Real Epoch" : `Pyth Sample #${d.market?.sampleCount ?? ""}`, sig: d.tx },
          ]);
        }
        if (d.settled) {
          await loadRealStatus();
        }
      } catch {} finally {
        realCrankLock.current = false;
      }
    };
    const id = setInterval(runCrank, 20000);
    const onVis = () => {
      if (typeof document !== "undefined" && !document.hidden) runCrank();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVis);
    }
    return () => {
      clearInterval(id);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVis);
      }
    };
  }, [realMarket, loadRealStatus]);

  const handleJoinReal = async (side: 0 | 1) => {
    if (!realMarket || !activePubkey || realBusy) return;
    const sizeNum = Number(realSizeSol);
    if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > 0.05) {
      setRealMsg("Pick a size between 0.001 and 0.05 SOL.");
      return;
    }
    const sizeLamports = BigInt(Math.round(sizeNum * 1e9));
    setRealBusy(true);
    setRealMsg(`Joining ${side === 0 ? "Long Wild" : "Short Wild"} on Pyth epoch...`);
    try {
      const tx = await buildOpenPositionTx(
        connection,
        activePubkey,
        new web3.PublicKey(realMarket.marketPda),
        side,
        sizeLamports
      );
      const sig = await signAndSend(tx);
      setRealJoined(true);
      setRealTxs((prev) => [...prev, { label: `Join Real ${side === 0 ? "Long" : "Short"}`, sig }]);
      setRealMsg("Joined! Keep this tab open for about 12 minutes while Pyth samples land.");
      await Promise.all([refreshBalance(), loadMyGames()]);
    } catch (e: any) {
      setRealMsg(friendlyError(e, "Join failed. Please try again."));
    } finally {
      setRealBusy(false);
    }
  };

  const handleClaimReal = async () => {
    if (!realMarket || !activePubkey || realBusy) return;
    setRealBusy(true);
    setRealMsg("Claiming payout from Real Epoch...");
    try {
      const tx = await buildClaimTx(connection, activePubkey, new web3.PublicKey(realMarket.marketPda));
      const sig = await signAndSend(tx);
      setRealClaimed(true);
      setRealTxs((prev) => [...prev, { label: "Claim Real Payout", sig }]);
      setRealMsg("Real Epoch payout claimed!");
      await Promise.all([refreshBalance(), loadMyGames()]);
    } catch (e: any) {
      setRealMsg(friendlyError(e, "Claim failed. Please try again."));
    } finally {
      setRealBusy(false);
    }
  };

  const handleClaimFromMyGames = async (marketPda: string) => {
    if (!activePubkey || claimingPda) return;
    setClaimingPda(marketPda);
    try {
      const tx = await buildClaimTx(connection, activePubkey, new web3.PublicKey(marketPda));
      const sig = await signAndSend(tx);
      setWalletMsg(`Claimed payout! Tx: ${sig.slice(0, 8)}...`);
      setDripTx(sig);
      await Promise.all([refreshBalance(), loadMyGames()]);
    } catch (e: any) {
      setWalletMsg(friendlyError(e, "Claim failed. Please try again."));
    } finally {
      setClaimingPda(null);
    }
  };

  const demoCanSettle =
    demoMarket && !demoMarket.isSettled && nowSec >= demoMarket.epochEnd + demoMarket.maxAgeSec;
  const demoCountdown = demoMarket
    ? nowSec < demoMarket.epochStart
      ? `Starts in ${fmtSec(demoMarket.epochStart - nowSec)}`
      : nowSec < demoMarket.epochEnd
        ? `Window: ${fmtSec(demoMarket.epochEnd - nowSec)} left`
        : !demoMarket.isSettled && nowSec < demoMarket.epochEnd + demoMarket.maxAgeSec
          ? `Grace: ${fmtSec(demoMarket.epochEnd + demoMarket.maxAgeSec - nowSec)}`
          : demoMarket.isSettled
            ? "Settled"
            : "Ready to settle"
    : "Ready";

  const demoRvNum = demoMarket ? Number(demoMarket.isSettled ? demoMarket.rv : demoMarket.runningRv) : 0;
  const demoLineNum = demoMarket ? Number(demoMarket.strikeK) : 1471782;
  const demoWinnerText =
    demoMarket && demoMarket.isSettled
      ? demoMarket.isVoid
        ? "Game cancelled, everyone got their money back."
        : demoRvNum > demoLineNum
          ? "Long Wild won (swings beat the line)."
          : "Short Wild won (SOL stayed calmer than the line)."
      : "";

  const badge = healthBadge(realMarket?.health);
  const realCountdown = realMarket
    ? nowSec < realMarket.epochStart
      ? `Join open: ${fmtSec(realMarket.epochStart - nowSec)}`
      : nowSec < realMarket.epochEnd
        ? `Window: ${fmtSec(realMarket.epochEnd - nowSec)} left`
        : !realMarket.isSettled && nowSec < realMarket.epochEnd + realMarket.maxAgeSec
          ? `Grace: ${fmtSec(realMarket.epochEnd + realMarket.maxAgeSec - nowSec)}`
          : realMarket.isSettled
            ? "Settled"
            : "Settling soon"
    : "Loading";

  return (
    <div style={{ minHeight: "100vh", background: "#fafafa", paddingBottom: 80 }}>
      {/* App Header */}
      <header className="app-header" style={{ background: "var(--color-paper)", borderBottom: "1px solid var(--color-ink)", padding: "14px 24px" }}>
        <div
          className="shell"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <BrandMark />
            <Link href="/" className="nav-link" style={{ fontSize: 15 }}>
              &larr; Overview
            </Link>
            <Link href="/evidence" className="nav-link" style={{ fontSize: 15 }}>
              Evidence
            </Link>
            <span className="pill pill-lavender">Devnet Only</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div
              className="tnum"
              style={{
                border: "1px solid var(--color-ink)",
                borderRadius: 10,
                padding: "7px 12px",
                background: "#fafafa",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {activePubkey ? (
                <>
                  {extPubkey ? "Wallet" : "Practice Wallet"}:{" "}
                  <a
                    href={explorerAddress(activePubkey.toBase58())}
                    target="_blank"
                    rel="noreferrer"
                    style={{ textDecoration: "underline" }}
                  >
                    {activePubkey.toBase58().slice(0, 4)}...{activePubkey.toBase58().slice(-4)}
                  </a>{" "}
                  · <strong>{lamportsToSol(walletBal)} SOL</strong>
                </>
              ) : (
                "Initializing wallet..."
              )}
            </div>

            <button
              type="button"
              className="key-btn key-btn-mint press"
              onClick={handleDrip}
              disabled={dripBusy || !activePubkey}
            >
              {dripBusy ? "Sending..." : `Top up ${dripPreviewSol} SOL`}
            </button>

            <button type="button" className="key-btn press" onClick={handleNewPracticeWallet} disabled={dripBusy || demoBusy || realBusy}>
              New Wallet
            </button>

            {!extPubkey && burner && (
              <button
                type="button"
                className="key-btn press"
                onClick={handleCopyWalletKey}
                title="Practice wallet only — Devnet play SOL"
              >
                {copiedKey ? "Key Copied" : "Copy wallet key"}
              </button>
            )}

            <button type="button" className="key-btn press" onClick={handleConnectWallet}>
              {extPubkey ? "Wallet Connected" : "Connect Phantom"}
            </button>
          </div>
        </div>
      </header>

      <main className="shell app-main" style={{ padding: "28px 24px 0" }}>
        {faucetLow && activePubkey && (
          <div
            className="notice-box"
            style={{
              background: "var(--color-butter)",
              marginBottom: 16,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <strong>Practice faucet is low.</strong> Use{" "}
              <a href="https://faucet.solana.com" target="_blank" rel="noreferrer" style={{ textDecoration: "underline", fontWeight: 600 }}>
                faucet.solana.com
              </a>{" "}
              to fund your practice wallet: <code>{activePubkey.toBase58()}</code>
            </div>
            <button type="button" className="key-btn press" onClick={handleCopyAddress} style={{ padding: "6px 12px 8px", fontSize: 14 }}>
              {copiedAddr ? "Copied!" : "Copy Address"}
            </button>
          </div>
        )}

        {(walletMsg || dripTx || prefundState === "loading") && (
          <div
            className="notice-box"
            style={{
              background: prefundState === "loading" ? "var(--color-butter)" : "var(--color-sky)",
              marginBottom: 20,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <span>
              {prefundState === "loading"
                ? "Getting your practice coins ready..."
                : walletMsg}
              {prefundSec && prefundState === "ready" ? "" : ""}
            </span>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {prefundState === "error" && (
                <button type="button" className="key-btn press" onClick={handleDrip} disabled={dripBusy}>
                  Retry Top-Up
                </button>
              )}
              {dripTx && (
                <a href={explorerTx(dripTx)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline", fontWeight: 500 }}>
                  View top-up tx &rarr;
                </a>
              )}
            </div>
          </div>
        )}

        <div className="console-grid">
          {/* LEFT: 90s FAST DEMO */}
          <section className="paper-card" style={{ display: "grid", gap: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div>
                <span className="pill pill-butter" style={{ marginBottom: 10 }}>
                  DEMO FEED (simulated prices, program rules are real)
                </span>
                <h1 className="t-card" style={{ fontSize: 28 }}>90-Second Fast Demo</h1>
              </div>
              <span className="pill pill-lavender tnum">{demoCountdown}</span>
            </div>

            <div className="side-grid">
              <button
                type="button"
                className={`side-card press ${demoSide === 0 ? "active-long" : ""}`}
                onClick={() => setDemoSide(0)}
                disabled={demoBusy}
              >
                <div style={{ fontWeight: 600, fontSize: 17 }}>Long Wild</div>
                <div style={{ fontSize: 14, color: "#444", marginTop: 4 }}>
                  Win if swings beat the line. Posts 1&times; stake.
                </div>
              </button>
              <button
                type="button"
                className={`side-card press ${demoSide === 1 ? "active-short" : ""}`}
                onClick={() => setDemoSide(1)}
                disabled={demoBusy}
              >
                <div style={{ fontWeight: 600, fontSize: 17 }}>Short Wild</div>
                <div style={{ fontSize: 14, color: "#444", marginTop: 4 }}>
                  Win if SOL stays calmer. Posts 3&times; stake.
                </div>
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "end" }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span className="t-meta">Size (SOL, max 0.05)</span>
                <input
                  className="field-input"
                  type="number"
                  step="0.01"
                  min="0.001"
                  max="0.05"
                  value={demoSizeSol}
                  onChange={(e) => setDemoSizeSol(e.target.value)}
                  disabled={demoBusy}
                />
              </label>

              <button
                type="button"
                className="key-btn key-btn-ink press"
                onClick={handleStartDemo}
                disabled={demoBusy || !activePubkey}
                style={{ height: 46 }}
              >
                {demoBusy ? "Working..." : "Start Demo Game"}
              </button>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, color: "#444" }}>
              <input
                type="checkbox"
                checked={skipDemoTicks}
                onChange={(e) => setSkipDemoTicks(e.target.checked)}
                disabled={demoBusy}
              />
              <span>Skip demo ticks (test void refund)</span>
            </label>

            {demoMarket && !demoMarket.isSettled && (
              <div className="notice-box" style={{ background: "var(--color-butter)", fontSize: 14, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <span><strong>Keep this tab open and visible</strong> so demo ticks arrive on time.</span>
                <span className="tnum"><strong>Ticks: {demoMarket.sampleCount} / {demoMarket.nMin + 1} min</strong> ({demoMarket.returnsCount} returns)</span>
              </div>
            )}

            <MiniPriceChart points={demoTicks} />

            <div className="stat-grid">
              <div className="stat-tile">
                <div className="stat-label">Swing Score</div>
                <div className="stat-val">
                  {swingScore(demoMarket ? (demoMarket.isSettled ? demoMarket.rv : demoMarket.runningRv) : "0")}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Line (Target)</div>
                <div className="stat-val">{swingScore(demoMarket ? demoMarket.strikeK : "1471782")}</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Samples</div>
                <div className="stat-val">{demoMarket ? `${demoMarket.sampleCount} (N=${demoMarket.returnsCount})` : "0"}</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Latest Price</div>
                <div className="stat-val">{demoMarket?.hasSample ? fmtPrice(demoMarket.lastPrice) : "$—"}</div>
              </div>
            </div>

            {demoMarket && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="key-btn key-btn-butter press"
                  onClick={handleSettleDemo}
                  disabled={!demoCanSettle || demoBusy}
                >
                  Settle Round
                </button>
                <button
                  type="button"
                  className="key-btn key-btn-mint press"
                  onClick={handleClaimDemo}
                  disabled={!demoMarket.isSettled || !demoJoined || demoClaimed || demoBusy}
                >
                  {demoClaimed ? "Claimed" : "Claim Payout"}
                </button>
                {demoMarket.isSettled && (
                  <button
                    type="button"
                    className="key-btn key-btn-ink press"
                    onClick={() => {
                      setSkipDemoTicks(false);
                      handleStartDemo();
                    }}
                    disabled={demoBusy}
                  >
                    Play again
                  </button>
                )}
                <a
                  href={explorerAddress(demoMarket.marketPda)}
                  target="_blank"
                  rel="noreferrer"
                  className="key-btn press"
                >
                  Market Account
                </a>
              </div>
            )}

            {(demoMsg || demoWinnerText) && (
              <div
                className="notice-box"
                style={{
                  background: demoMarket?.isVoid ? "var(--color-blush)" : demoMarket?.isSettled ? "var(--color-mint)" : demoBusyError ? "var(--color-butter)" : "#fafafa",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div>
                  {demoWinnerText ? <strong>{demoWinnerText} </strong> : null}
                  <span>{demoMsg !== demoWinnerText ? demoMsg : ""}</span>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {demoBusyError && (
                    <button type="button" className="key-btn press" onClick={handleStartDemo} disabled={demoBusy}>
                      Retry
                    </button>
                  )}
                  {demoNeedTopUp && (
                    <button type="button" className="key-btn key-btn-mint press" onClick={handleDrip} disabled={dripBusy}>
                      {dripBusy ? "Sending..." : `Top up ${dripPreviewSol} SOL`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {demoTxs.length > 0 && (
              <div style={{ display: "grid", gap: 6 }}>
                <div className="t-meta">Demo Transaction Log</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {demoTxs.map((t, i) => (
                    <a
                      key={`${t.sig}-${i}`}
                      href={explorerTx(t.sig)}
                      target="_blank"
                      rel="noreferrer"
                      className="pill pill-sky"
                      style={{ textTransform: "none", fontWeight: 500 }}
                    >
                      {t.label} &nearr;
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT: 10m REAL MODE */}
          <section className="paper-card" style={{ display: "grid", gap: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div>
                <span className="pill pill-mint" style={{ marginBottom: 10 }}>
                  {priceDiffersFromMarket
                    ? "Pyth devnet sponsored feed (may differ from market)"
                    : "LIVE PYTH FEED (10-minute epoch)"}
                </span>
                <h2 className="t-card" style={{ fontSize: 28 }}>Real Mode — Pyth SOL/USD</h2>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className={`pill ${badge.cls}`}>{badge.label}</span>
                <span className="pill pill-lavender tnum">{realCountdown}</span>
              </div>
            </div>

            {realError ? (
              <div
                className="notice-box"
                style={{ background: "var(--color-peach)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}
              >
                <span>{realError}</span>
                <button type="button" className="key-btn press" onClick={() => loadRealStatus(true)}>
                  Retry
                </button>
              </div>
            ) : !realMarket ? (
              <div className="notice-box" style={{ background: "#fafafa" }}>
                Loading Pyth epoch from Solana Devnet...
              </div>
            ) : (
              <>
                {realMarket.reason && (
                  <div
                    className="notice-box"
                    style={{
                      background:
                        realMarket.health === "void-bound" || realMarket.health === "void"
                          ? "var(--color-blush)"
                          : realMarket.health === "running-at-risk"
                            ? "var(--color-butter)"
                            : "#fafafa",
                      fontSize: 14,
                    }}
                  >
                    <strong>Status:</strong> {realMarket.reason}
                    {createBlockedReason ? ` (${createBlockedReason})` : ""}
                  </div>
                )}

                <div className="stat-grid">
                  <div className="stat-tile">
                    <div className="stat-label">Swing Score</div>
                    <div className="stat-val">{swingScore(realMarket.isSettled ? realMarket.rv : realMarket.runningRv)}</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Line (Target)</div>
                    <div className="stat-val">956,243</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Samples</div>
                    <div className="stat-val">{realMarket.sampleCount} (N={realMarket.returnsCount})</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Latest Pyth</div>
                    <div className="stat-val">
                      {realMarket.hasSample
                        ? fmtPrice(realMarket.lastPrice)
                        : pythPriceQuote
                          ? `$${pythPriceQuote.toFixed(2)}`
                          : "$—"}
                    </div>
                  </div>
                </div>

                {pythPriceQuote && marketPriceQuote && (
                  <div style={{ fontSize: 13, color: "#555" }} className="tnum">
                    Pyth Devnet: ${pythPriceQuote.toFixed(2)} · Public Market: ${marketPriceQuote.toFixed(2)}
                  </div>
                )}

                <div style={{ display: "grid", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span className="t-meta">Real Epoch Bet Size (SOL, max 0.05)</span>
                    <input
                      className="field-input"
                      type="number"
                      step="0.01"
                      min="0.001"
                      max="0.05"
                      value={realSizeSol}
                      onChange={(e) => setRealSizeSol(e.target.value)}
                      disabled={realBusy}
                    />
                  </label>

                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="key-btn key-btn-mint press"
                      onClick={() => handleJoinReal(0)}
                      disabled={realBusy || realJoined || realMarket.health !== "upcoming"}
                    >
                      Join Long Wild
                    </button>
                    <button
                      type="button"
                      className="key-btn key-btn-butter press"
                      onClick={() => handleJoinReal(1)}
                      disabled={realBusy || realJoined || realMarket.health !== "upcoming"}
                    >
                      Join Short Wild
                    </button>
                    <button
                      type="button"
                      className="key-btn key-btn-ink press"
                      onClick={handleClaimReal}
                      disabled={!realMarket.isSettled || !realJoined || realClaimed || realBusy}
                    >
                      {realClaimed ? "Claimed" : "Claim Real Payout"}
                    </button>
                    {realMarket.isSettled && realJoined && (
                      <button
                        type="button"
                        className="key-btn press"
                        onClick={() => {
                          setRealDismissed(true);
                          setRealJoined(false);
                          setRealClaimed(false);
                          loadRealStatus(true);
                        }}
                      >
                        Next Epoch
                      </button>
                    )}
                    <a
                      href={explorerAddress(realMarket.marketPda)}
                      target="_blank"
                      rel="noreferrer"
                      className="key-btn press"
                    >
                      Epoch Account
                    </a>
                  </div>
                </div>

                <div className="notice-box" style={{ background: "#fafafa", fontSize: 14 }}>
                  Real mode needs this tab open for about 12 minutes. If it closes, the game is cancelled and everyone is refunded.
                </div>

                {realMsg && (
                  <div className="notice-box" style={{ background: "var(--color-sky)" }}>
                    {realMsg}
                  </div>
                )}

                {realTxs.length > 0 && (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div className="t-meta">Real Epoch Transaction Log</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {realTxs.map((t, i) => (
                        <a
                          key={`${t.sig}-${i}`}
                          href={explorerTx(t.sig)}
                          target="_blank"
                          rel="noreferrer"
                          className="pill pill-mint"
                          style={{ textTransform: "none", fontWeight: 500 }}
                        >
                          {t.label} &nearr;
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Past Real Epochs */}
            <div style={{ borderTop: "1px solid var(--color-ink)", paddingTop: 18, display: "grid", gap: 10 }}>
              <div className="t-meta">Past Real Epochs</div>
              {evidenceEpoch1 && (
                <div style={{ border: "1px solid var(--color-ink)", borderRadius: 12, padding: 12, background: "#fafafa", fontSize: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <strong>evidence/real_epoch_1 (19 samples · RV 1,536,400)</strong>
                    <span className="pill pill-mint">Long Won</span>
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
                    <a href={explorerAddress(evidenceEpoch1.marketPda)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                      Market
                    </a>
                    <a href={explorerTx(evidenceEpoch1.settleTx)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                      Settle Tx
                    </a>
                    <a href={explorerTx(evidenceEpoch1.claimLongTx)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                      Long Claim Tx
                    </a>
                    <a href={explorerTx(evidenceEpoch1.claimShortTx)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                      Short Claim Tx
                    </a>
                  </div>
                </div>
              )}

              {pastReal.slice(0, 3).map((m) => (
                <div
                  key={m.marketPda}
                  style={{
                    border: "1px solid #ddd",
                    borderRadius: 12,
                    padding: 10,
                    fontSize: 13,
                    display: "flex",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <span className="tnum">
                    ID {m.marketId} · {m.sampleCount} samples · {m.isVoid ? "VOID (Refunded)" : `RV ${swingScore(m.rv)}`}
                  </span>
                  <a href={explorerAddress(m.marketPda)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                    Explorer &nearr;
                  </a>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* MY GAMES */}
        <section className="paper-card" style={{ marginTop: 24, display: "grid", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <span className="pill pill-lavender" style={{ marginBottom: 8 }}>
                Wallet Positions
              </span>
              <h2 className="t-card" style={{ fontSize: 24 }}>My Games</h2>
            </div>
            <button type="button" className="key-btn press" onClick={loadMyGames} disabled={myGamesBusy || !activePubkey}>
              {myGamesBusy ? "Refreshing..." : "Refresh My Games"}
            </button>
          </div>

          {myGames.length === 0 ? (
            <p className="t-body" style={{ color: "#555", fontSize: 15 }}>
              No positions found for this wallet yet. Start a 90-second demo or join an upcoming real epoch above.
            </p>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {myGames.map((g) => (
                <div
                  key={g.positionPda}
                  style={{
                    border: "1px solid var(--color-ink)",
                    borderRadius: 14,
                    padding: 14,
                    background: "#fafafa",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "grid", gap: 4 }}>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <span className={`pill ${g.market.isDemo ? "pill-butter" : "pill-mint"}`}>
                        {g.market.isDemo ? "90s Demo" : "10m Real"}
                      </span>
                      <span className="pill pill-sky">
                        {g.side === 0 ? "Long Wild" : "Short Wild"} · {lamportsToSol(Number(g.size))} SOL
                      </span>
                      <span className={`pill ${g.status === "void" ? "pill-blush" : g.status === "settled" ? "pill-lime" : "pill-lavender"}`}>
                        {g.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="tnum" style={{ fontSize: 13, color: "#444" }}>
                      Market{" "}
                      <a href={explorerAddress(g.marketPda)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                        {g.marketPda.slice(0, 6)}...{g.marketPda.slice(-4)}
                      </a>{" "}
                      · Samples {g.market.sampleCount} ·{" "}
                      {g.status === "settled"
                        ? `RV ${swingScore(g.market.rv)} vs K ${swingScore(g.market.strikeK)}`
                        : g.status === "void"
                          ? "Full refund"
                          : `Line ${swingScore(g.market.strikeK)}`}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {g.claimed ? (
                      <span className="pill pill-mint">Claimed</span>
                    ) : g.status === "settled" || g.status === "void" ? (
                      <button
                        type="button"
                        className="key-btn key-btn-mint press"
                        onClick={() => handleClaimFromMyGames(g.marketPda)}
                        disabled={claimingPda === g.marketPda}
                      >
                        {claimingPda === g.marketPda ? "Claiming..." : "Claim"}
                      </button>
                    ) : (
                      <span style={{ fontSize: 13, color: "#666" }}>In progress</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
