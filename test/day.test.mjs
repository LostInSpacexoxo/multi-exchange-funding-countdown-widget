import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nock from "nock";
import { planOrder, executeOrder } from "../dist/index.js";
if (!nock.isActive() || process.env.NOCK_OFF === "true")
  throw new Error("Offline SDK tests require active network interception");
nock.disableNetConnect();
test("persisted UTC day notional survives a new process and corrupted journals block orders", async (t) => {
  const home = (process.env.HOME = mkdtempSync(join(tmpdir(), "funding-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".funding-countdown");
  mkdirSync(dir);
  const file = join(dir, "orders.json");
  process.env.BINANCE_API_KEY = randomBytes(16).toString("hex");
  process.env.BINANCE_API_SECRET = randomBytes(32).toString("hex");
  const plan = planOrder({
    exchange: "binance",
    symbol: "BTC/USDT",
    side: "sell",
    price: "25000",
    quantity: "0.01",
  });
  const entries = Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    owner: "example",
    status: "cancelled",
    day: new Date().toISOString().slice(0, 10),
    plan,
  }));
  writeFileSync(file, JSON.stringify(entries));
  await assert.rejects(executeOrder(plan, { live: true }), /Aggregate/);
  writeFileSync(file, "[{}]");
  await assert.rejects(executeOrder(plan, { live: true }), /journal/);
});
