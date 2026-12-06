import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = "https://varry.vercel.app";
const SHOT_DIR = path.resolve("../../evidence/screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const DEVICES = [
  {
    name: "iPhone13_390",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  },
  {
    name: "Pixel7_412",
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  },
  {
    name: "SmallPhone_360",
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
  },
  {
    name: "SmallPhone_320",
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  },
];

async function checkLayout(browser) {
  const results = [];
  for (const dev of DEVICES) {
    const ctx = await browser.newContext(dev);
    const page = await ctx.newPage();
    const consoleErrors = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });

    // Check /
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    const homeMetrics = await page.evaluate(() => {
      const hScroll = document.documentElement.scrollWidth > window.innerWidth;
      const hero = document.querySelector("h1")?.getBoundingClientRect();
      const cta = [...document.querySelectorAll("a")].find((a) => a.textContent?.includes("Try 90s Fast Demo"))?.getBoundingClientRect();
      const smallText = [...document.querySelectorAll("p, a, button, td, th, li")]
        .filter((el) => el.offsetParent !== null && (el.textContent?.trim().length || 0) > 0)
        .map((el) => ({ tag: el.tagName, text: el.textContent.trim().slice(0, 25), size: parseFloat(getComputedStyle(el).fontSize) }))
        .filter((x) => x.size < 14);
      const smallTaps = [...document.querySelectorAll("button, a.key-btn")]
        .filter((el) => el.offsetParent !== null)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent?.trim().slice(0, 25), w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter((x) => x.h < 44 || x.w < 44);
      return {
        hScroll,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        heroAboveFold: hero ? hero.bottom <= window.innerHeight : false,
        ctaAboveFold: cta ? cta.bottom <= window.innerHeight : false,
        smallTextCount: smallText.length,
        smallTextSample: smallText.slice(0, 5),
        smallTapsCount: smallTaps.length,
        smallTapsSample: smallTaps.slice(0, 5),
      };
    });
    await page.screenshot({ path: path.join(SHOT_DIR, `t10_home_${dev.name}.png`) });

    // Check /app (mock /api/drip so layout check doesn't burn IP faucet quota)
    await page.route("**/api/drip", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, alreadyFunded: true }) })
    );
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    const appMetrics = await page.evaluate(() => {
      const hScroll = document.documentElement.scrollWidth > window.innerWidth;
      const startBtn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Start Demo Game"))?.getBoundingClientRect();
      const smallTaps = [...document.querySelectorAll("button, a.key-btn, input[type='number']")]
        .filter((el) => el.offsetParent !== null)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent?.trim().slice(0, 25) || el.tagName, w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter((x) => x.h < 44 || x.w < 44);
      return {
        hScroll,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        startReachableWithoutScroll: startBtn ? startBtn.bottom <= window.innerHeight : false,
        startBottom: startBtn ? Math.round(startBtn.bottom) : null,
        vh: window.innerHeight,
        smallTapsCount: smallTaps.length,
        smallTapsSample: smallTaps.slice(0, 6),
      };
    });
    await page.screenshot({ path: path.join(SHOT_DIR, `t10_app_${dev.name}.png`) });
    results.push({ device: dev.name, homeMetrics, appMetrics, consoleErrors });
    await ctx.close();
  }
  return results;
}

async function checkT7Faucet(browser) {
  const ctx = await browser.newContext(DEVICES[0]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);

  // 7b: lowFaucet: true
  await page.route("**/api/drip", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, lowFaucet: true, error: "Practice faucet is low. Use faucet.solana.com to fund your practice wallet." }),
    })
  );
  await page.getByRole("button", { name: /Top up/i }).click();
  await page.waitForTimeout(400);
  const lowFaucetVisible = await page.locator("text=Practice faucet is low").first().isVisible();
  const hasFaucetLink = await page.locator("a[href*='faucet.solana.com']").first().isVisible();
  const hasCopyAddr = await page.getByRole("button", { name: /Copy Address/i }).first().isVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, "t7_low_faucet.png") });

  // 7a: 429 rate limit
  await page.unroute("**/api/drip");
  await page.route("**/api/drip", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ error: "Rate limit: max 5 practice top-ups every 10 minutes per IP." }),
    })
  );
  await page.getByRole("button", { name: /Top up/i }).click();
  await page.waitForTimeout(400);
  const rateLimitText = await page.locator(".notice-box").first().innerText().catch(() => "");

  // 7c: 500 from /api/drip
  await page.unroute("**/api/drip");
  await page.route("**/api/drip", (route) => route.fulfill({ status: 500, body: "Internal Server Error" }));
  await page.getByRole("button", { name: /Top up/i }).click();
  await page.locator("text=Server error (500)").waitFor({ timeout: 4000 }).catch(() => {});
  const drip500Text = await page.locator("body").innerText();
  const hasRetryBtn = await page.getByRole("button", { name: "Retry Top-Up" }).isVisible();

  // 7c-2: 500 from /api/demo/create
  await page.unroute("**/api/drip");
  await page.route("**/api/drip", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, alreadyFunded: true }) })
  );
  await page.route("**/api/rpc", async (route) => {
    const req = route.request();
    const post = req.postData() || "";
    if (post.includes('"getBalance"')) {
      const parsed = JSON.parse(post);
      const makeRes = (id) => ({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: 20000000 } });
      const body = Array.isArray(parsed) ? parsed.map((p) => makeRes(p.id)) : makeRes(parsed.id);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    }
    return route.continue();
  });
  await page.route("**/api/demo/create", (route) => route.fulfill({ status: 500, body: "Internal Server Error" }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Start Demo Game" }).click();
  await page.locator("text=Server error (500)").waitFor({ timeout: 4000 }).catch(() => {});
  const create500Text = await page.locator("body").innerText();
  const startStillEnabled = await page.getByRole("button", { name: "Start Demo Game" }).isEnabled();

  await ctx.close();
  return {
    lowFaucetVisible,
    hasFaucetLink,
    hasCopyAddr,
    rateLimitText,
    drip500Plain: drip500Text.includes("Server error (500)"),
    hasRetryBtn,
    create500Plain: create500Text.includes("Server error (500)"),
    startStillEnabled,
  };
}

async function checkT6WalletSafety(browser) {
  const out = [];
  for (const dev of [DEVICES[0], DEVICES[1], DEVICES[3]]) {
    const ctx = await browser.newContext(dev);
    const page = await ctx.newPage();
    // Intercept drip so wallet stays at 0 without burning SOL
    await page.route("**/api/drip", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, alreadyFunded: true }) })
    );
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    let newWalletDialogMsg = "";
    let copyKeyDialogMsg = "";
    page.once("dialog", async (d) => {
      newWalletDialogMsg = d.message();
      await d.dismiss();
    });
    await page.getByRole("button", { name: "New Wallet" }).click();
    await page.waitForTimeout(200);

    page.once("dialog", async (d) => {
      copyKeyDialogMsg = d.message();
      await d.dismiss();
    });
    await page.getByRole("button", { name: "Copy wallet key" }).click();
    await page.waitForTimeout(200);

    out.push({
      device: dev.name,
      newWalletConfirmShown: newWalletDialogMsg.includes("unclaimed payouts"),
      copyKeyWarningShown: copyKeyDialogMsg.includes("Practice wallet only"),
    });
    await ctx.close();
  }

  // 6b: "Claim first" block when an unclaimed settled position exists
  const ctx2 = await browser.newContext(DEVICES[0]);
  const page2 = await ctx2.newPage();
  await page2.route("**/api/drip", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, alreadyFunded: true }) })
  );
  await page2.route("**/api/positions*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        games: [
          {
            positionPda: "11111111111111111111111111111111",
            marketPda: "22222222222222222222222222222222",
            side: 0,
            size: "10000000",
            claimed: false,
            status: "settled",
            market: {
              marketPda: "22222222222222222222222222222222",
              marketId: "999",
              epochStart: 100,
              epochEnd: 190,
              strikeK: "1471782",
              nMin: 8,
              isDemo: true,
              sampleCount: 14,
              returnsCount: 13,
              lastPrice: "14000000000",
              lastPublishTime: 185,
              firstPublishTime: 105,
              hasSample: true,
              runningRv: "1600000",
              rv: "1600000",
              isVoid: false,
              isSettled: true,
              totalLongSize: "10000000",
              totalShortSize: "0",
              maxAgeSec: 12,
              maxGapSec: 25,
            },
          },
        ],
      }),
    })
  );
  await page2.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await page2.locator("text=Practice coins ready").waitFor({ timeout: 10000 });
  await page2.locator("text=222222").first().waitFor({ timeout: 10000 });
  await page2.getByRole("button", { name: "New Wallet" }).click();
  await page2.locator("text=Claim first before creating a new wallet").waitFor({ timeout: 4000 }).catch(() => {});
  const claimFirstBlocked = await page2.locator("text=Claim first before creating a new wallet").isVisible();
  await ctx2.close();
  out.push({ claimFirstBlocked });
  return out;
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const t10 = await checkLayout(browser);
  const t7 = await checkT7Faucet(browser);
  const t6 = await checkT6WalletSafety(browser);
  await browser.close();
  console.log("T10_LAYOUT:", JSON.stringify(t10, null, 2));
  console.log("T7_FAUCET:", JSON.stringify(t7, null, 2));
  console.log("T6_WALLET:", JSON.stringify(t6, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
