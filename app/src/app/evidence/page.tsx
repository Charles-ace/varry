import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Reveal } from "@/components/Reveal";

const PROGRAM_ID = "C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi";

const RUNS = [
  {
    name: "Phase 1C — First Real Pyth Epoch (real_epoch_1)",
    detail: "19 Pyth samples (N=18), RV 1,536,400 vs K 956,243. Long & Short settled & claimed.",
    links: [
      { label: "Market", href: "https://explorer.solana.com/address/7T4myCMTaZg6kBj98nZDw3ts7DqWEcgUbuyXhP28qL3r?cluster=devnet" },
      { label: "Settle Tx", href: "https://explorer.solana.com/tx/3acrwhFNkxXwyKqtB7j255grQfjryncSh68wPpw7M2mA2nHFfAvqxrmPfv5yVRjbso14vqpvb4xPuYfySzCpop6?cluster=devnet" },
      { label: "Long Claim", href: "https://explorer.solana.com/tx/4Fp6BncxxiXgV3GGXpUXS2j6TQXhE56LDcnDTGfsjN5rX2HyJmd6ZxDbUjz1kH4zFSsCvqUtu3vHgp9Yox16KW5f?cluster=devnet" },
      { label: "Short Claim", href: "https://explorer.solana.com/tx/5adMygXiwxEQKHyXxZrQeYechRz2xi1dUc9UTJ1LyCA2u4MB6yqtRBULYSGngyHshwaBf9d6EBqDb8KvdVZgdqYw?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2B — Run A (Full 90s Fast Demo)",
    detail: "13 samples (N=12), RV 2,647,534 vs K 956,243. Long Wild won (0.0122 -> 0.0293 SOL).",
    links: [
      { label: "Market", href: "https://explorer.solana.com/address/2D3miXv6U7i4LVdp3a6TBDcMTKTQ2R29N2AboyBUNHn7?cluster=devnet" },
      { label: "Join Tx", href: "https://explorer.solana.com/tx/5qMJYvqbmnjFKnd2Edq9zLSoQxaebQunXvgvm7PFhXqNHtSiykXhrpXH6RiD8PBod8Ghg3wzxBJsZDhsAjLbPaTK?cluster=devnet" },
      { label: "Settle Tx", href: "https://explorer.solana.com/tx/2CWGy3GHCauijC1ZGsmWRLDoPuJQWXL3WkbetSB6jAuVckQJ83fkA39UG9j6sCM2p749bahhQADk1hVHmFfNpMnX?cluster=devnet" },
      { label: "Claim Tx", href: "https://explorer.solana.com/tx/63kMKfJeG6RsDGaaRJceZiesRo6cFKdZmyRu5DPx82L7DHrVjULhvRWjy9Pf4evLkqcZzLxMk9boLzzUQoy992hH?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2B — Run B (10m Live Pyth Real Mode Epoch)",
    detail: "29 Pyth samples (N=28), RV 549,113 vs K 956,243. Short Wild won.",
    links: [
      { label: "Market", href: "https://explorer.solana.com/address/97sXmV15Hn3mMLkNcNn9BmEEqwLaEmF4FBmZvjfV7C4K?cluster=devnet" },
      { label: "Join Tx", href: "https://explorer.solana.com/tx/2MeSWfmrhQRtZ32Seg25RmCpJ1VfKJ8BRe4RW5gYsYE2PdvLXigcPoohCnM44H56Nmp6LNuNcCzzJq5PwXRa7eL1?cluster=devnet" },
      { label: "Settle Tx", href: "https://explorer.solana.com/tx/5Sbkcp2yvg94F8uNZME9BC3noRUMFRCzGULMwtqKhyJiCPpgJGivyKFuLe6McygtjeQeCskhP1GFcPcdayRcKJKH?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2B — Run C (Void Refund Demo, Skip Ticks)",
    detail: "0 samples (N=0). Settled as VOID and refunded 0.01 SOL stake in full.",
    links: [
      { label: "Market", href: "https://explorer.solana.com/address/F1iZpSfUGb7SihZVHSZjiZyiAE7RgpHzpfQKEM5Sgbtf?cluster=devnet" },
      { label: "Join Tx", href: "https://explorer.solana.com/tx/53YwgeZHj1mA68fF8yxXmPwKndvWKsLmv8ku1bg5io4Nynp2TMUDE9GBSsF6ZHisS3M277zTPSxphCRPkLPrS3fr?cluster=devnet" },
      { label: "Settle Tx", href: "https://explorer.solana.com/tx/2dQKeuGQPAxUCLBda2nEpq3bfFZE3BoPdgqPhfYB3ekVYquNtdecEjvQiEeMq2ByNxYRL2zppKPyiZv1fZJmCfW5?cluster=devnet" },
      { label: "Claim Refund", href: "https://explorer.solana.com/tx/4nhU8CnKQb6JHpeuGsm2pct36uNjqKxGthGb2ByDbG4HWhSnST7zdUrA4amAhzzd9isn7apBm6m32f67zFcybAPH?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2D — Games 1 to 3 (390px Mobile Back-to-Back)",
    detail: "Game 1 VOID (13s gap on old 12s limit), Game 2 Long Wild won (RV 3,066,089 vs K 1,471,782), Game 3 Long Wild won (RV 1,843,219 vs K 1,471,782).",
    links: [
      { label: "Game 1 Market", href: "https://explorer.solana.com/address/2t3aNKGzrD7t4PviKNMZgPjDG6tX94zsTf3621LaemEa?cluster=devnet" },
      { label: "Game 1 Settle", href: "https://explorer.solana.com/tx/2PWm1tMZ1m8XtVp72Jq4VF6N5T5kDFBBKoG8PYMAXSiZe7CUXBJcRT2bdrtZ4mtmMrRa9uoLWyoYyCSdyrHiABsJ?cluster=devnet" },
      { label: "Game 2 Market", href: "https://explorer.solana.com/address/3pvN1x2s2AwUdDrA4HnC8LbRDxzg1kyWd8xMPVEv5toU?cluster=devnet" },
      { label: "Game 2 Claim", href: "https://explorer.solana.com/tx/55e47LrxrqWfVqWVgnWEyaiP2tUeahceN9MPqtA4zo3gK17PfZqCdh8L6fysVXATzHdECN28PzX58oRKL2Dn5SuL?cluster=devnet" },
      { label: "Game 3 Market", href: "https://explorer.solana.com/address/G1SuVgHxHovQsqxuk3q8egqmc6nU8QirfphPNCtMpqq?cluster=devnet" },
      { label: "Game 3 Claim", href: "https://explorer.solana.com/tx/2VGW5whoa3DATmBefWvyaaNfyDFFYRYkJxknKpVU7rCD2XqZyWjwjCGYyj4h7VKRQx1L2GUyGoDR5KM8UrDsPn4v?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2E — 15-Game Demo Soak Test (0 Voids)",
    detail: "15/15 demo games settled & claimed with 0 voids (max_gap_sec = 25s), median 135.8s (create -> claim), Long Wild won 5/15 (33.3%).",
    links: [
      { label: "Soak Report (GitHub)", href: "https://github.com/Charles-ace/varry/blob/master/evidence/soak_results.md" },
      { label: "Sample Game #1", href: "https://explorer.solana.com/address/HAchrSUZRNCwum5WNXGqkeqaEfZmftgMStxaesHSEMiQ?cluster=devnet" },
      { label: "Sample Game #15", href: "https://explorer.solana.com/address/9GaXzZuVH17ye9cQPRfqG8jhnH7rWcih2dguHXhzJTJ5?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2F — 2x4 Concurrent Soak & Capacity (8 Games)",
    detail: "4 simultaneous games x 2 rounds on Helius Developer plan (50 RPS, 60/60 burst in 1.84s): 8/8 settled & claimed, 0 voids, 0 429s, 100% reconciled (median 137.2s).",
    links: [
      { label: "Concurrent Report (GitHub)", href: "https://github.com/Charles-ace/varry/blob/master/evidence/concurrent_soak.md" },
      { label: "Batch 1 Game #1", href: "https://explorer.solana.com/address/J5JGFeUYajGiZvm9NKi4Crwx3KdFEE2NxJ2AtGHAWX1h?cluster=devnet" },
      { label: "Batch 2 Game #8", href: "https://explorer.solana.com/address/HTUBGf5kFXdckAg5ctZgcEMqHX1cFF2C41qA9xUVvHJV?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2H — Hard Mobile Stress Test & Real Mode (T1–T11)",
    detail: "100% Slow 4G & Slow 3G completion across 390px/412px/320px; T8 Real Mode on iPhone 13 Slow 4G (22 Pyth samples, RV 1,519,728 vs K 956,243, claimed from My Games).",
    links: [
      { label: "Stress Report (GitHub)", href: "https://github.com/Charles-ace/varry/blob/master/evidence/mobile_stress.md" },
      { label: "T8 Real Epoch", href: "https://explorer.solana.com/address/P5xptSt1dAusq7uiCpahJAptE2N5QsUT37GhFJn6LVp?cluster=devnet" },
      { label: "T8 Settle Tx", href: "https://explorer.solana.com/tx/4RVzpXGRe1QaDd1CSGgMbm65AkKn9Jq3pBv9dF7fp41Brrqh3pnwo1wZaoafkvx7FF641BGaSHwfMLyN9uhXq4Kk?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2J — Final Tick Reliability & 4x3 Concurrency (n_min = 6)",
    detail: "10/10 sequential (140/140 = 100% ticks landed, 0 voids), 4/4 concurrent (41/41 = 100% ticks landed), 4x3 concurrency (12/12 settled, 0 voids, 9-10 samples/game), plus fresh-wallet Long & Short user runs.",
    links: [
      { label: "Long Market", href: "https://explorer.solana.com/address/5QsNi9c937YpEdV5R7HRaVZTpiGgNh3yiJELxZLJuStx?cluster=devnet" },
      { label: "Long Claim", href: "https://explorer.solana.com/tx/4hEq6msd1iupUMVhPPYgGVwAgQezaM5ssJm3ta3Vo1HTTX16ug2auRDvXUtATEKMBJMqfMvkWRXsWZCJoum8HoTv?cluster=devnet" },
      { label: "Short Market", href: "https://explorer.solana.com/address/8GnehPk97WreuD9jJd9D1H9VS64BxxvL674Qc3upxWLg?cluster=devnet" },
      { label: "Short Claim", href: "https://explorer.solana.com/tx/4QnRmNY7psQrZ3pNjqRHkoGvfvNFsQ3rzH2tU5EDKjAmDpTi2zp1zaN6h6gJVoAM8H4S6vw6bh2aUmjDSWmAcZ2A?cluster=devnet" },
    ],
  },
  {
    name: "Phase 2K — Code Freeze Verification (Short-Ready Prefund & Regression)",
    detail: "0.0325 SOL auto-prefund covers both Long & Short; fresh Short (131.6s), fresh Long (131.1s), Long->Short switch without second drip, and 4x concurrency (4/4 settled, 0 voids).",
    links: [
      { label: "Short Market", href: "https://explorer.solana.com/address/AGMeA8imSWcj8wxqwDBJsT8hAneWDfxmSkPfwSgquo6n?cluster=devnet" },
      { label: "Short Claim", href: "https://explorer.solana.com/tx/5T1w426xdpf65StbfdqTXifoCN3vTx7XWPPg1nL7ozH8sE971sKSDxGyF9xJcDPBG8YkbsmSHRUTLbVo8DgaFhdg?cluster=devnet" },
      { label: "Long Market", href: "https://explorer.solana.com/address/8vNSznmfZhjdhfKbjhhkxXRCJnuE7K8hVM6nnPY2JF8z?cluster=devnet" },
      { label: "Long Claim", href: "https://explorer.solana.com/tx/4JbyfxTaZC6YiKGhrZvcjApAmb57VqCFjXH64yz81J9HnQyXow3dSSDMbeWiLRTwkaoLD73kRFRHtKN3CgNa2zws?cluster=devnet" },
    ],
  },
];

export default function EvidencePage() {
  return (
    <>
      <Navbar />
      <main style={{ padding: "120px 24px 80px" }}>
        <div className="shell" style={{ display: "grid", gap: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
            <div>
              <span className="pill pill-mint" style={{ marginBottom: 12 }}>
                On-Chain Proof Ledger
              </span>
              <h1 className="t-h2">Varry Devnet Evidence</h1>
            </div>
            <Link href="/app" className="key-btn key-btn-ink press">
              Open App Console
            </Link>
          </div>

          <section className="paper-card" style={{ background: "var(--color-lavender)", display: "grid", gap: 10 }}>
            <div className="t-meta">Deployed Program &amp; Authority</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}>
              <span>
                <strong>Program ID:</strong>{" "}
                <a
                  href={`https://explorer.solana.com/address/${PROGRAM_ID}?cluster=devnet`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ textDecoration: "underline" }}
                >
                  <code>{PROGRAM_ID}</code>
                </a>
              </span>
              <span className="pill pill-mint">Upgrade authority: none (frozen)</span>
            </div>
            <p className="t-body" style={{ fontSize: 15 }}>
              ProgramData: <code>8kkDwov9UtQrwjBfo246k9NuvyTBQQxubnvYSbXf2Bv9</code> &middot; Deployed SHA-256:{" "}
              <code>835397dd5cdd82f9f0e84fecd101179ce3fefd3f58badbf69e39c4bde462aae3</code>. Upgrade authority was
              permanently set to <code>none</code> (immutable) on Devnet:{" "}
              <a
                href="https://explorer.solana.com/tx/3SrFWdt95kfyR3KpT1iM5mhwu2Gbu99GEuDJtLYa6M5htwmVc4DpeQMtBSQJtQg9enHGczP4v1CZmtE4fqeT39yc?cluster=devnet"
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: "underline", fontWeight: 500 }}
              >
                Freeze Tx &nearr;
              </a>
            </p>
          </section>

          <section style={{ display: "grid", gap: 16 }}>
            {RUNS.map((run, idx) => (
              <Reveal key={run.name} delay={idx * 70}>
                <article className="paper-card" style={{ display: "grid", gap: 12 }}>
                  <h2 className="t-card">{run.name}</h2>
                  <p className="t-body" style={{ color: "#444" }}>
                    {run.detail}
                  </p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {run.links.map((l) => (
                      <a
                        key={l.label}
                        href={l.href}
                        target="_blank"
                        rel="noreferrer"
                        className="key-btn press"
                        style={{ padding: "6px 12px 8px", fontSize: 14 }}
                      >
                        {l.label} &nearr;
                      </a>
                    ))}
                  </div>
                </article>
              </Reveal>
            ))}
          </section>
        </div>
      </main>
    </>
  );
}
