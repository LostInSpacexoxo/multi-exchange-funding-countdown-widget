import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { serve } from "../dist/index.js";
const executablePath = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  chromium.executablePath(),
].find((p) => p && existsSync(p));
test(
  "browser mounts, ticks, filters, resizes and falls back without injecting markup",
  { skip: !executablePath },
  async (t) => {
    const server = await serve({ fixture: true, port: 0 });
    t.after(() => server.close());
    const browser = await chromium.launch({ executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:" + server.address().port + "/iframe");
    const timer = page.locator("time").first();
    const initial = await timer.textContent();
    await page.waitForFunction(
      (value) =>
        document.querySelector("div").shadowRoot.querySelector("time")
          .textContent !== value,
      initial,
      { timeout: 3000 },
    );
    assert.equal(await page.locator(".chart svg").count(), 10);
    await page.locator("summary").click();
    await page.locator("input").first().uncheck();
    await page.locator("select").selectOption("ETH/USDT");
    assert.equal(await page.locator(".chart svg").count(), 9);
    await page.setViewportSize({ width: 360, height: 740 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
    await page.route("**/malformed*", (route) =>
      route.fulfill({
        json: {
          symbol: "BTC/USDT",
          asOf: Date.now(),
          rows: [{ exchange: "<img onerror=alert()>" }],
        },
      }),
    );
    await page.evaluate(() => {
      const host = document.createElement("main");
      document.body.append(host);
      window.mount = window.mountFundingCountdownWidget(host, {
        endpoint: "/malformed",
      });
    });
    await page.getByText("Offline · fixture").waitFor({ timeout: 3000 });
    assert.equal(await page.locator("img").count(), 0);
    await page.route("**/malformed*", (route) =>
      route.fulfill({
        json: {
          symbol: "BTC/USDT",
          asOf: Date.now(),
          fixture: false,
          rows: [
            {
              exchange: "htx",
              rate: 0.0001,
              intervalHours: 4,
              nextFundingTime: Date.now() + 100000,
            },
            {
              exchange: "okx",
              rate: null,
              intervalHours: 8,
              nextFundingTime: Date.now() + 100000,
            },
          ],
        },
      }),
    );
    await page.evaluate(() => window.mount.refresh());
    assert.equal(await page.locator("main time").count(), 1);
    assert.equal(await page.locator("main .badge").textContent(), "Partial");
    await page.evaluate(() => window.mount.destroy());
    assert.equal(await page.locator("main time").count(), 0);
  },
);
