import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = "https://varry.vercel.app";
const SHOT_DIR = path.resolve("../../evidence/screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    downloadThroughput: Math.floor((1.6 * 1024 * 1024) / 8),
    uploadThroughput: Math.floor((750 * 1024) / 8),
    latency: 150,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 500) failedRequests.push(`${r.status()} ${r.url()}`);
  });

  const t0 = Date.now();
  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });

  // Wait for wallet pre-fund (or retry if needed)
  await page.waitForFunction(
    () => {
      const m = document.body.innerText.match(/Practice Wallet:.*?(\d+\.\d{4})\s*SOL/);
      return m && parseFloat(m[1]) >= 0.011;
    },
    null,
    { timeout: 60000 }
  );

  // Wait until Join Long Wild is enabled (upcoming epoch ready)
  const joinBtn = page.getByRole("button", { name: "Join Long Wild" });
  await page.waitForFunction(
    () => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === "Join Long Wild");
      return b && !b.disabled;
    },
    null,
    { timeout: 12 * 60 * 1000 }
  );

  const epochAccountHref = await page.locator("a", { hasText: "Epoch Account" }).getAttribute("href");
  await joinBtn.click();
  await page.locator("text=Joined! Keep this tab open for about 12 minutes").waitFor({ timeout: 60000 });
  await page.screenshot({ path: path.join(SHOT_DIR, "t8_real_joined.png") });

  // Wait up to 15 minutes for the Real Epoch to settle (or void) while tab stays open & cranking
  await page.waitForFunction(
    () => {
      const claimReal = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Claim Real Payout"));
      return claimReal && !claimReal.disabled;
    },
    null,
    { timeout: 15 * 60 * 1000 }
  );
  await page.screenshot({ path: path.join(SHOT_DIR, "t8_real_settled.png") });

  // Claim from My Games (to verify My Games Claim button on real epoch)
  const myGamesSection = page.locator("section", { hasText: "My Games" });
  await myGamesSection.getByRole("button", { name: "Refresh My Games" }).click();
  const myClaimBtn = myGamesSection.getByRole("button", { name: "Claim", exact: true }).first();
  await myClaimBtn.waitFor({ state: "visible", timeout: 30000 });
  await myClaimBtn.click();
  await myGamesSection.locator("text=Claimed").first().waitFor({ timeout: 60000 });
  await page.screenshot({ path: path.join(SHOT_DIR, "t8_real_claimed.png") });

  const explorerLinks = await page.evaluate(() =>
    [...document.querySelectorAll("a[href*='explorer.solana.com']")]
      .map((a) => ({ text: a.textContent?.trim(), href: a.getAttribute("href") }))
  );
  const bodyText = await page.locator("body").innerText();
  await ctx.close();
  await browser.close();

  console.log(
    "T8_REAL_MOBILE:",
    JSON.stringify(
      {
        pass: true,
        elapsedSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
        epochAccountHref,
        explorerLinks,
        consoleErrors,
        failedRequests,
        realSnippet: bodyText.match(/Real Mode[\s\S]{0,600}/)?.[0] || "",
      },
      null,
      2
    )
  );
}

main().catch(async (e) => {
  console.error("T8_FAIL:", e);
  process.exit(1);
});
