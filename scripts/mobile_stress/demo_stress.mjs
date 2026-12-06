import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const web3 = require("../../app/node_modules/@solana/web3.js");

const WALLET_POOL_PATH = path.join(os.tmpdir(), "varry_seeded_wallets.json");

async function seedWallets(count, lamportsEach = 13_000_000) {
  const conn = new web3.Connection("https://varry.vercel.app/api/rpc", "confirmed");
  let pool = [];
  try {
    pool = JSON.parse(fs.readFileSync(WALLET_POOL_PATH, "utf8"));
  } catch {}
  while (pool.length < count) {
    pool.push(Array.from(web3.Keypair.generate().secretKey));
  }
  fs.writeFileSync(WALLET_POOL_PATH, JSON.stringify(pool));

  const selected = pool.slice(0, count);
  for (let i = 0; i < selected.length; i++) {
    const kp = web3.Keypair.fromSecretKey(Uint8Array.from(selected[i]));
    const bal = await conn.getBalance(kp.publicKey, "confirmed");
    if (bal >= 11_850_000) continue;
    for (let attempt = 0; attempt < 15; attempt++) {
      const res = await fetch("https://varry.vercel.app/api/drip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pubkey: kp.publicKey.toBase58(), side: 0, sizeLamports: 10_000_000 }),
      });
      if (res.ok) break;
      if (res.status === 429) {
        console.error(`Drip rate limited for wallet ${i + 1}, waiting 65s...`);
        await new Promise((r) => setTimeout(r, 65000));
        continue;
      }
      throw new Error(`Drip failed (${res.status}): ${await res.text()}`);
    }
  }
  return selected;
}

const BASE = "https://varry.vercel.app";
const SHOT_DIR = path.resolve("../../evidence/screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const DEVICES = {
  iphone13: {
    name: "iPhone13",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  },
  pixel7: {
    name: "Pixel7",
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  },
  small320: {
    name: "Small320",
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  },
};

const CONDITIONS = {
  fast: null,
  slow4g: {
    offline: false,
    downloadThroughput: Math.floor((1.6 * 1024 * 1024) / 8),
    uploadThroughput: Math.floor((750 * 1024) / 8),
    latency: 150,
    cpuRate: 4,
  },
  slow3g: {
    offline: false,
    downloadThroughput: Math.floor((400 * 1024) / 8),
    uploadThroughput: Math.floor((400 * 1024) / 8),
    latency: 400,
    cpuRate: 4,
  },
};

async function attachThrottle(ctx, page, condKey) {
  const cond = CONDITIONS[condKey];
  if (!cond) return;
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: cond.offline,
    downloadThroughput: cond.downloadThroughput,
    uploadThroughput: cond.uploadThroughput,
    latency: cond.latency,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cond.cpuRate });
}

async function waitForFunded(page) {
  await page.waitForFunction(
    () => {
      const el = document.body.innerText;
      const m = el.match(/Practice Wallet:.*?(\d+\.\d{4})\s*SOL/);
      return m && parseFloat(m[1]) >= 0.011;
    },
    null,
    { timeout: 45000 }
  );
}

async function playDemoGame(browser, devKey, condKey, label, opts = {}) {
  const dev = DEVICES[devKey];
  const ctx = await browser.newContext(dev);
  if (opts.seededSecretKey) {
    await ctx.addInitScript((sk) => {
      localStorage.setItem("varry_burner_keypair_v1", JSON.stringify(sk));
    }, opts.seededSecretKey);
  }
  const page = await ctx.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  let createCalls = 0;
  let settleCalls = 0;
  let dripCalls = 0;
  let count429 = 0;

  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.url().includes("/api/demo/create")) createCalls++;
    if (r.url().includes("/api/demo/settle")) settleCalls++;
    if (r.url().includes("/api/drip")) dripCalls++;
    if (r.status() === 429) count429++;
    if (r.status() >= 500) failedRequests.push(`${r.status()} ${r.url()}`);
  });

  await attachThrottle(ctx, page, condKey);
  const t0 = Date.now();
  try {
    if (opts.strangerFromHome) {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await page.getByRole("link", { name: "Try 90s Fast Demo" }).click();
    } else {
      await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    }

    await waitForFunded(page);

    if (opts.tapAbuse) {
      const startBtn = page.getByRole("button", { name: "Start Demo Game" });
      await startBtn.dblclick();
    } else {
      await page.getByRole("button", { name: "Start Demo Game" }).click();
    }

    // Wait for Join to complete (Ticks banner or Settle Round button appears)
    await page.locator("text=Keep this tab open and visible").waitFor({ timeout: 45000 });

    if (opts.offlineBlipSec) {
      await page.waitForTimeout(26000); // wait into ticking window
      await ctx.setOffline(true);
      await page.waitForTimeout(opts.offlineBlipSec * 1000);
      await ctx.setOffline(false);
    }

    if (opts.reloadMidGame === "tick3") {
      await page.waitForFunction(
        () => /Ticks:\s*[3-9]/.test(document.body.innerText),
        null,
        { timeout: 65000 }
      );
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("text=Keep this tab open and visible").waitFor({ timeout: 20000 });
    }

    if (opts.hideSec) {
      await page.waitForTimeout(26000);
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(opts.hideSec * 1000);
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        document.dispatchEvent(new Event("visibilitychange"));
      });
    }

    const settleBtn = page.getByRole("button", { name: "Settle Round" });
    await settleBtn.waitFor({ state: "visible", timeout: 140000 });
    await page.waitForFunction(
      () => {
        const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Settle Round"));
        return b && !b.disabled;
      },
      null,
      { timeout: 150000 }
    );

    if (opts.reloadMidGame === "settle") {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () => {
          const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Settle Round"));
          return b && !b.disabled;
        },
        null,
        { timeout: 25000 }
      );
    }

    if (opts.tapAbuse) {
      await settleBtn.dblclick();
    } else {
      await settleBtn.click();
    }

    const claimBtn = page.getByRole("button", { name: "Claim Payout" });
    await page.waitForFunction(
      () => {
        const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Claim Payout"));
        return b && !b.disabled;
      },
      null,
      { timeout: 45000 }
    );

    if (opts.reloadMidGame === "after_settle") {
      await page.reload({ waitUntil: "domcontentloaded" });
      // Verify Claim comes back in My Games AND Claim Payout, and click Claim in My Games
      const myGamesClaim = page.locator("section", { hasText: "My Games" }).getByRole("button", { name: "Claim", exact: true }).first();
      await myGamesClaim.waitFor({ state: "visible", timeout: 25000 });
      await myGamesClaim.click();
      await page.locator("section", { hasText: "My Games" }).locator("text=Claimed").first().waitFor({ timeout: 45000 });
    } else {
      if (opts.tapAbuse) {
        await claimBtn.dblclick();
      } else {
        await claimBtn.click();
      }

      await page.waitForFunction(
        () => [...document.querySelectorAll("button")].some((x) => x.textContent?.trim() === "Claimed"),
        null,
        { timeout: 45000 }
      );
    }

    const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
    const bodyText = await page.locator("body").innerText();
    await page.screenshot({ path: path.join(SHOT_DIR, `${label}.png`) });
    await ctx.close();
    return {
      label,
      device: devKey,
      condition: condKey,
      pass: true,
      elapsedSec,
      createCalls,
      settleCalls,
      dripCalls,
      count429,
      consoleErrors,
      failedRequests,
      outcomeSnippet: bodyText.match(/(Long Wild won.*|Short Wild won.*|Game cancelled.*)/)?.[0] || "OK",
    };
  } catch (e) {
    await page.screenshot({ path: path.join(SHOT_DIR, `${label}_FAIL.png`) }).catch(() => {});
    await ctx.close();
    return {
      label,
      device: devKey,
      condition: condKey,
      pass: false,
      elapsedSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
      error: e.message,
      createCalls,
      settleCalls,
      count429,
      consoleErrors,
      failedRequests,
    };
  }
}

async function main() {
  const mode = process.argv[2] || "batch1";
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  let out = [];

  if (mode === "t1_fast") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "fast", "t1_iphone13_fast", { seededSecretKey: w[0] }),
      playDemoGame(browser, "pixel7", "fast", "t1_pixel7_fast", { seededSecretKey: w[1] }),
      playDemoGame(browser, "small320", "fast", "t1_small320_fast", { seededSecretKey: w[2] }),
    ]);
  } else if (mode === "t1_slow4g") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "slow4g", "t1_iphone13_slow4g", { seededSecretKey: w[0] }),
      playDemoGame(browser, "pixel7", "slow4g", "t1_pixel7_slow4g", { seededSecretKey: w[1] }),
      playDemoGame(browser, "small320", "slow4g", "t1_small320_slow4g", { seededSecretKey: w[2] }),
    ]);
  } else if (mode === "t1_slow3g") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "slow3g", "t1_iphone13_slow3g", { seededSecretKey: w[0] }),
      playDemoGame(browser, "pixel7", "slow3g", "t1_pixel7_slow3g", { seededSecretKey: w[1] }),
      playDemoGame(browser, "small320", "slow3g", "t1_small320_slow3g", { seededSecretKey: w[2] }),
    ]);
  } else if (mode === "t2_bg") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "fast", "t2_bg_10s", { hideSec: 10, seededSecretKey: w[0] }),
      playDemoGame(browser, "iphone13", "fast", "t2_bg_30s", { hideSec: 30, seededSecretKey: w[1] }),
      playDemoGame(browser, "iphone13", "fast", "t2_bg_60s", { hideSec: 60, seededSecretKey: w[2] }),
    ]);
  } else if (mode === "t3_reload") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "fast", "t3_reload_tick3", { reloadMidGame: "tick3", seededSecretKey: w[0] }),
      playDemoGame(browser, "pixel7", "fast", "t3_reload_settle", { reloadMidGame: "settle", seededSecretKey: w[1] }),
      playDemoGame(browser, "small320", "fast", "t3_reload_after_settle", { reloadMidGame: "after_settle", seededSecretKey: w[2] }),
    ]);
  } else if (mode === "t4_t5_t11") {
    const w = await seedWallets(3);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "fast", "t4_offline_8s", { offlineBlipSec: 8, seededSecretKey: w[0] }),
      playDemoGame(browser, "iphone13", "fast", "t4_offline_20s", { offlineBlipSec: 20, seededSecretKey: w[1] }),
      playDemoGame(browser, "iphone13", "fast", "t5_tap_abuse", { tapAbuse: true, seededSecretKey: w[2] }),
      playDemoGame(browser, "iphone13", "fast", "t11_stranger", { strangerFromHome: true }), // unseeded: tests /api/drip live!
    ]);
  } else if (mode === "t9_6ctx") {
    const w = await seedWallets(6);
    out = await Promise.all([
      playDemoGame(browser, "iphone13", "fast", "t9_c1", { seededSecretKey: w[0] }),
      playDemoGame(browser, "iphone13", "fast", "t9_c2", { seededSecretKey: w[1] }),
      playDemoGame(browser, "pixel7", "fast", "t9_c3", { seededSecretKey: w[2] }),
      playDemoGame(browser, "pixel7", "fast", "t9_c4", { seededSecretKey: w[3] }),
      playDemoGame(browser, "small320", "fast", "t9_c5", { seededSecretKey: w[4] }),
      playDemoGame(browser, "small320", "fast", "t9_c6", { seededSecretKey: w[5] }),
    ]);
  }

  await browser.close();
  console.log(`RESULT_${mode}:`, JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
