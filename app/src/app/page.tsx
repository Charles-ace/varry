import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Reveal } from "@/components/Reveal";

const REAL_EPOCH_1_EXPLORER = {
  market: "https://explorer.solana.com/address/7T4myCMTaZg6kBj98nZDw3ts7DqWEcgUbuyXhP28qL3r?cluster=devnet",
  settle: "https://explorer.solana.com/tx/3acrwhFNkxXwyKqtB7j255grQfjryncSh68wPpw7M2mA2nHFfAvqxrmPfv5yVRjbso14vqpvb4xPuYfySzCpop6?cluster=devnet",
  claimLong: "https://explorer.solana.com/tx/4Fp6BncxxiXgV3GGXpUXS2j6TQXhE56LDcnDTGfsjN5rX2HyJmd6ZxDbUjz1kH4zFSsCvqUtu3vHgp9Yox16KW5f?cluster=devnet",
  claimShort: "https://explorer.solana.com/tx/5adMygXiwxEQKHyXxZrQeYechRz2xi1dUc9UTJ1LyCA2u4MB6yqtRBULYSGngyHshwaBf9d6EBqDb8KvdVZgdqYw?cluster=devnet",
};

const STEPS = [
  {
    num: "01",
    title: "Pick a side before the round starts",
    copy: "Choose Long Wild if you expect big SOL swings, or Short Wild if you expect a calm stretch. Cap your bet at 0.05 SOL.",
    tone: "key-btn-sky",
    pill: "pill-sky",
    tag: "Before start",
  },
  {
    num: "02",
    title: "The program measures the swings",
    copy: "Price ticks land on-chain during the window. If the feed stalls or misses coverage, the round voids and everyone gets refunded.",
    tone: "key-btn-butter",
    pill: "pill-butter",
    tag: "On-chain math",
  },
  {
    num: "03",
    title: "Settle and claim straight from the vault",
    copy: "Anyone can trigger settlement after the grace window. Winners claim directly from the Solana Devnet program vault.",
    tone: "key-btn-mint",
    pill: "pill-mint",
    tag: "Zero-sum",
  },
];

const FAQS = [
  {
    q: "How does Varry measure \"wildness\"?",
    a: "In plain terms, Varry measures realized variance: every time a new price sample arrives, the program calculates the percentage move from the previous sample, squares it, and averages those squared moves across the round. Big back-and-forth swings push the swing score above the line; quiet flat prices keep it below.",
  },
  {
    q: "What happens if the price feed stops updating?",
    a: "The round automatically marks itself VOID and refunds 100% of every player's collateral. Specifically, if fewer than 12 returns arrive, if any gap between samples exceeds the limit, or if coverage at the start or end of the window is missing, nobody wins or loses.",
  },
  {
    q: "Can I get liquidated mid-round?",
    a: "No. Payoffs are strictly bounded between losing your stake (-1x) and winning up to 3x your stake (+3x). Short Wild posts 3x upfront so the worst-case payout is always 100% funded before the round begins.",
  },
  {
    q: "Is this real money?",
    a: "No. Varry runs exclusively on Solana Devnet with free practice SOL. In the app you can generate a throwaway browser wallet and top up just what one game needs in one click, or connect Phantom / Solflare on Devnet.",
  },
];

export default function LandingPage() {
  return (
    <>
      <Navbar />
      <main>
        {/* HERO — Lavender Band */}
        <section id="top" className="hero-band">
          <div className="shell hero-enter" style={{ textAlign: "center", maxWidth: 820 }}>
            <div style={{ marginBottom: 24, display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
              <span className="pill pill-mint">Solana Devnet</span>
              <span className="pill pill-butter">Play Money · 0.05 SOL Max</span>
            </div>

            <h1 className="t-display">
              Bet on how wild SOL&apos;s price gets, not which way it goes.
            </h1>

            <p className="t-lead" style={{ marginTop: 22, maxWidth: 640, marginInline: "auto" }}>
              Practice money, 90 second games.
            </p>

            <div
              style={{
                marginTop: 32,
                display: "flex",
                justifyContent: "center",
              }}
            >
              <Link href="/app" className="key-btn key-btn-lg key-btn-ink press">
                Try 90s Fast Demo
              </Link>
            </div>

            <p className="t-hand" style={{ marginTop: 22, opacity: 0.8 }}>
              No wallet install needed — top up just what one round needs in one click
            </p>
          </div>
        </section>

        {/* STEP CARDS — Bridging Lavender into Paper */}
        <section id="how" aria-label="How Varry works" className="steps-band">
          <div className="steps-backdrop" />
          <div className="shell steps-grid">
            {STEPS.map((s, idx) => (
              <Reveal key={s.num} delay={idx * 90} style={{ display: "flex" }}>
                <article
                  className="paper-card"
                  style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 20, width: "100%" }}
                >
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
                      <span className="tnum" style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.04em" }}>
                        {s.num}
                      </span>
                      <span className={`pill ${s.pill}`}>{s.tag}</span>
                    </div>
                    <h2 className="t-card" style={{ marginBottom: 10 }}>
                      {s.title}
                    </h2>
                    <p className="t-body" style={{ color: "#444" }}>
                      {s.copy}
                    </p>
                  </div>
                  <div>
                    <Link href="/app" className={`key-btn press ${s.tone}`}>
                      Open console &rarr;
                    </Link>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        {/* PAYOFFS — Bounded Zero-Sum Bars */}
        <section id="payoff" style={{ padding: "20px 24px 96px" }}>
          <div className="shell">
            <Reveal>
              <div style={{ maxWidth: 680, marginBottom: 40 }}>
                <span className="pill pill-lime" style={{ marginBottom: 14 }}>
                  Bounded Risk
                </span>
                <h2 className="t-h2">Fixed collateral upfront. Zero-sum settlement at the end.</h2>
                <p className="t-body" style={{ marginTop: 14, color: "#444" }}>
                  Every round compares the measured swing score against a line set per round &mdash;{" "}
                  <strong>1,471,782 ppm&sup2;</strong> in 90-second Demo Mode and{" "}
                  <strong>956,243 ppm&sup2;</strong> in 10-minute Real Mode (each capped at 4&times;). No margin calls, no liquidations.
                </p>
              </div>
            </Reveal>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 24 }}>
              <Reveal delay={60}>
                <div className="paper-card" style={{ background: "var(--color-mint)", height: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                  <h3 className="t-card">Long Wild</h3>
                  <span className="pill" style={{ background: "#fff" }}>Posts 1× stake (S)</span>
                </div>
                <p className="t-body" style={{ marginBottom: 18 }}>
                  You win when SOL moves more than the line. Maximum loss is <strong>−1×</strong> (your stake).
                  Maximum payout is <strong>+3×</strong> profit (4× total back).
                </p>
                <div style={{ background: "#fff", border: "1px solid #1d1d1d", borderRadius: 12, padding: 14 }}>
                  <div className="t-meta" style={{ marginBottom: 6 }}>Payoff range</div>
                  <div className="tnum" style={{ fontSize: 22, fontWeight: 600 }}>0 SOL &rarr; 4× S</div>
                </div>
                </div>
              </Reveal>

              <Reveal delay={140}>
                <div className="paper-card" style={{ background: "var(--color-butter)", height: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                  <h3 className="t-card">Short Wild</h3>
                  <span className="pill" style={{ background: "#fff" }}>Posts 3× stake (3S)</span>
                </div>
                <p className="t-body" style={{ marginBottom: 18 }}>
                  You win when SOL stays calmer than the line. Posting 3× upfront guarantees Long Wild&apos;s
                  +3× upside is always 100% covered in the vault.
                </p>
                <div style={{ background: "#fff", border: "1px solid #1d1d1d", borderRadius: 12, padding: 14 }}>
                  <div className="t-meta" style={{ marginBottom: 6 }}>Payoff range</div>
                  <div className="tnum" style={{ fontSize: 22, fontWeight: 600 }}>0 SOL &rarr; 4× S</div>
                </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* REAL VS MOCKED + TRUST NOTES */}
        <section id="truth" style={{ padding: "20px 24px 96px" }}>
          <div className="shell">
            <Reveal>
              <div style={{ maxWidth: 700, marginBottom: 32 }}>
                <span className="pill pill-blush" style={{ marginBottom: 14 }}>
                  State Honesty
                </span>
                <h2 className="t-h2">What is real vs. mocked on Devnet.</h2>
                <p className="t-body" style={{ marginTop: 14, color: "#444" }}>
                  Both Fast Demo and Real Mode execute against the exact same deployed Solana program
                  (<code style={{ fontSize: 14 }}>C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi</code>).
                </p>
              </div>
            </Reveal>

            <Reveal delay={80}>
              <div className="table-wrap">
              <table className="cadence-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Status</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>On-chain math &amp; settlement</strong></td>
                    <td><span className="pill pill-mint">Real</span></td>
                    <td>Integer ppm returns, realized variance, void rules, solvency checks, and vault payouts on Devnet.</td>
                  </tr>
                  <tr>
                    <td><strong>10m Real Mode price feed</strong></td>
                    <td><span className="pill pill-mint">Real</span></td>
                    <td>Reads live Pyth sponsored SOL/USD <code>PriceUpdateV2</code> (<code>7UVimf...pjLiE</code>) on Devnet.</td>
                  </tr>
                  <tr>
                    <td><strong>90s Fast Demo price feed</strong></td>
                    <td><span className="pill pill-butter">Mocked</span></td>
                    <td>Program-owned demo feed updated every ~5s by the app server so judges can finish a round in 2 minutes.</td>
                  </tr>
                  <tr>
                    <td><strong>Counterparty &amp; SOL</strong></td>
                    <td><span className="pill pill-butter">Mocked / Play</span></td>
                    <td>Seeded Devnet vault backs every bet; all balances are free Devnet play SOL.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            </Reveal>

            <Reveal delay={120}>
              <div
                className="paper-card"
                style={{ marginTop: 24, background: "#fafafa", display: "grid", gap: 12 }}
              >
              <div className="t-meta">Trust notes &amp; verified evidence</div>
              <p className="t-body">
                <strong>Trust notes:</strong> The strike line is set by the admin at market creation. If the feed
                stalls or misses coverage, the round voids and refunds everyone. Samples are cranked by the open
                browser page or anyone calling <code>post_sample</code>.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                <span className="t-body" style={{ fontWeight: 500 }}>
                  First real Pyth epoch (19 samples, RV 1,536,400):
                </span>
                <a href={REAL_EPOCH_1_EXPLORER.market} target="_blank" rel="noreferrer" className="key-btn press" style={{ padding: "6px 12px 8px", fontSize: 14 }}>
                  Market Account
                </a>
                <a href={REAL_EPOCH_1_EXPLORER.settle} target="_blank" rel="noreferrer" className="key-btn press" style={{ padding: "6px 12px 8px", fontSize: 14 }}>
                  Settle Tx
                </a>
                <a href={REAL_EPOCH_1_EXPLORER.claimLong} target="_blank" rel="noreferrer" className="key-btn press" style={{ padding: "6px 12px 8px", fontSize: 14 }}>
                  Long Claim Tx
                </a>
                <a href={REAL_EPOCH_1_EXPLORER.claimShort} target="_blank" rel="noreferrer" className="key-btn press" style={{ padding: "6px 12px 8px", fontSize: 14 }}>
                  Short Claim Tx
                </a>
              </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" style={{ padding: "20px 24px 96px" }}>
          <div className="shell" style={{ maxWidth: 860 }}>
            <Reveal>
              <h2 className="t-h2" style={{ marginBottom: 28 }}>Questions</h2>
            </Reveal>
            <div style={{ display: "grid", gap: 14 }}>
              {FAQS.map((item, idx) => (
                <Reveal key={item.q} delay={idx * 60}>
                  <details className="faq-item">
                    <summary>
                      <span>{item.q}</span>
                      <span className="tnum" style={{ fontSize: 22 }}>+</span>
                    </summary>
                    <p className="t-body" style={{ marginTop: 14, color: "#444" }}>
                      {item.a}
                    </p>
                  </details>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* CLOSING */}
        <section style={{ padding: "0 24px 80px" }}>
          <Reveal>
            <div
              className="shell paper-card"
              style={{
                background: "var(--color-mint)",
                padding: "48px 32px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 20,
              }}
            >
              <h2 className="t-h2">Try a 90-second round right now.</h2>
              <p className="t-lead" style={{ maxWidth: 560 }}>
                About 2 minutes, mostly the 90-second game &mdash; auto-funded practice wallet, live on-chain swing meter.
              </p>
              <Link href="/app" className="key-btn key-btn-lg key-btn-ink press">
                Open Varry App
              </Link>
            </div>
          </Reveal>
        </section>
      </main>
    </>
  );
}
