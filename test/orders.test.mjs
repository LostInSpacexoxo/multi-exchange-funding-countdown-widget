import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nock from "nock";
import {
  planOrder,
  executeOrder,
  cancelOrder,
  exchanges,
} from "../dist/index.js";
if (!nock.isActive() || process.env.NOCK_OFF === "true")
  throw new Error("Offline SDK tests require active network interception");
nock.disableNetConnect();
const input = {
  symbol: "BTC/USDT",
  exchange: "binance",
  side: "buy",
  price: "1000",
  quantity: "0.01",
};
const live = { live: true };
function setup(t) {
  const home = (process.env.HOME = mkdtempSync(join(tmpdir(), "funding-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return () =>
    readFileSync(join(home, ".funding-countdown", "orders.json"), "utf8");
}
function configure(exchange) {
  const name = exchange.toUpperCase();
  process.env[name + "_API_KEY"] = randomBytes(20).toString("hex");
  process.env[name + "_API_SECRET"] = randomBytes(32).toString("base64");
  process.env[name + "_PASSPHRASE"] = randomBytes(20).toString("hex");
  if (exchange === "coinbase")
    process.env.COINBASE_API_SECRET = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    }).privateKey.export({ format: "pem", type: "sec1" });
  if (exchange === "hyperliquid") {
    process.env.HYPERLIQUID_PRIVATE_KEY =
      "0x" + randomBytes(32).toString("hex");
    process.env.HYPERLIQUID_ACCOUNT_ADDRESS =
      "0x" + randomBytes(20).toString("hex");
  }
}
test("exact caps, strict dry defaults, no environment and malformed values", async () => {
  delete process.env.BINANCE_API_KEY;
  assert.equal((await executeOrder(input)).dryRun, true);
  assert.equal((await executeOrder(input, { live: "yes" })).dryRun, true);
  await assert.rejects(executeOrder(input, live), /credentials/);
  for (const price of ["25000.00000001", "-1", "1e3", "NaN", "0", "Infinity"])
    assert.throws(() => planOrder({ ...input, price }));
  assert.equal(planOrder({ ...input, price: "25000" }).notionalUsd, 250);
});
const mocks = {
  binance: [{ orderId: 123 }, { status: "CANCELED" }],
  bybit: [
    { retCode: 0, result: { orderId: "123" } },
    { retCode: 0, result: { orderId: "123" } },
  ],
  okx: [
    { code: "0", msg: "", data: [{ ordId: "123", sCode: "0" }] },
    { code: "0", msg: "", data: [{ ordId: "123", sCode: "0" }] },
  ],
  bitget: [
    { code: "00000", data: { orderId: "123" } },
    { code: "00000", data: { orderId: "123" } },
  ],
  coinbase: [
    { result: { order: { order_id: "123", order_state: "open" } } },
    { result: { order_id: "123", order_state: "cancelled" } },
  ],
  kraken: [
    { result: "success", sendStatus: { status: "placed", order_id: "123" } },
    {
      result: "success",
      cancelStatus: { status: "cancelled", order_id: "123" },
    },
  ],
  htx: [
    { status: "ok", data: { order_id_str: "123" } },
    { status: "ok", data: { successes: "123" } },
  ],
  gateio: [{ id: 123 }, { finish_as: "cancelled" }],
  kucoin: [
    { code: "200000", data: { orderId: "123" } },
    { code: "200000", data: { cancelledOrderIds: ["123"] } },
  ],
};
const meta = {
  htx: {
    status: "ok",
    data: [{ contract_code: "BTC-USDT", contract_size: 0.001 }],
  },
  gateio: { name: "BTC_USDT", quanto_multiplier: "0.001" },
  kucoin: {
    code: "200000",
    data: { symbol: "XBTUSDTM", isInverse: false, multiplier: 0.001 },
  },
  okx: {
    code: "0",
    msg: "",
    data: [
      { instId: "BTC-USDT-SWAP", ctValCcy: "BTC", ctMult: "1", ctVal: "0.001" },
    ],
  },
};
function intercept(exchange) {
  const calls = [];
  async function respond(req) {
    const raw = await req.text();
    const body = raw.startsWith("{")
      ? JSON.parse(raw)
      : Object.fromEntries(new URLSearchParams(raw));
    const url = new URL(req.url);
    const query = Object.fromEntries(url.searchParams);
    const headers = req.headers;
    if (req.method === "GET" && exchange === "bybit")
      return {
        retCode: 0,
        result: { list: [{ orderId: "123", orderStatus: "Cancelled" }] },
      };
    if (
      req.method === "GET" &&
      exchange === "okx" &&
      url.pathname.endsWith("/trade/order")
    )
      return {
        code: "0",
        msg: "",
        data: [{ ordId: "123", state: "canceled" }],
      };
    if (req.method === "GET") return meta[exchange];
    if (exchange === "coinbase" && url.pathname.endsWith("/auth")) {
      if (!body.params.token) throw new Error();
      return {
        result: {
          access_token: randomBytes(32).toString("hex"),
          expires_in: 3600,
          token_type: "bearer",
        },
      };
    }
    calls.push({ body, headers, query });
    if (exchange === "hyperliquid") {
      if (body.type === "allPerpMetas")
        return [{ universe: [{ name: "BTC", szDecimals: 5 }] }];
      if (body.type === "spotMeta") return { tokens: [], universe: [] };
      if (body.type === "perpDexs") return [null];
      if (body.type === "userRole") return { role: "user" };
      if (body.type === "maxBuilderFee") return 100;
      const type = body.action?.type;
      if (type === "order" || type === "cancel")
        return {
          status: "ok",
          response: {
            type,
            data: {
              statuses: [
                type === "order" ? { resting: { oid: 123 } } : "success",
              ],
            },
          },
        };
      return { status: "ok", response: { type: "default" } };
    }
    return mocks[exchange][calls.length - 1];
  }
  for (const method of ["get", "post", "delete"])
    nock(/.*/).persist()[method](/.*/).reply(200, respond);
  return calls;
}
function attribution(exchange, calls) {
  const { headers, body, query } = calls[0];
  const signed = {
    bybit: "x-bapi-sign",
    okx: "ok-access-sign",
    bitget: "access-sign",
    gateio: "sign",
    kucoin: "kc-api-sign",
    coinbase: "authorization",
    kraken: "authent",
  };
  if (signed[exchange])
    assert.ok(headers.get(signed[exchange]), "missing signature");
  switch (exchange) {
    case "binance":
      assert.ok(query.signature || body.signature);
      assert.match(
        query.newClientOrderId || body.newClientOrderId,
        /^x-AmC1cKnh/,
      );
      break;
    case "bybit":
      assert.equal(headers.get("x-referer"), "bybitapinode");
      break;
    case "okx":
      assert.equal(body.tag, "159881cb7207BCDE");
      assert.equal(body.sz, "10");
      break;
    case "gateio":
      assert.equal(headers.get("x-gate-channel-id"), "gateapinode");
      assert.equal(body.size, 10);
      break;
    case "bitget":
      assert.equal(headers.get("x-channel-api-code"), "hbnni");
      break;
    case "kucoin":
      assert.equal(headers.get("kc-api-partner"), "NODESDKFUTURES");
      assert.ok(headers.get("kc-api-partner-sign"));
      assert.equal(body.size, 10);
      break;
    case "coinbase":
      assert.match(body.params.label, /^cbnode/);
      break;
    case "kraken":
      assert.equal(body.broker || query.broker, "AA56 N84G TOOP ELJQ");
      break;
    case "htx":
      assert.ok(query.Signature);
      assert.equal(body.channel_code, "AA8568bd0c");
      assert.equal(body.volume, 10);
      break;
    case "hyperliquid": {
      const order = calls.find((c) => c.body.action?.type === "order").body;
      assert.ok(order.signature);
      assert.equal(order.action.builder.f, 100);
      assert.equal(
        order.action.builder.b,
        calls.find((c) => c.body.type === "maxBuilderFee").body.builder,
      );
      assert.equal(
        calls.find((c) => c.body.action?.type === "setReferrer").body.action
          .code,
        "SIEBLY",
      );
      break;
    }
  }
}
for (const exchange of exchanges)
  test(
    exchange + " signed SDK attribution and owned cancellation",
    async (t) => {
      const journal = setup(t);
      configure(exchange);
      const calls = intercept(exchange);
      t.after(() => nock.cleanAll());
      const order = await executeOrder({ ...input, exchange }, live);
      assert.equal(order.dryRun, false);
      assert.ok(
        !journal().includes(
          process.env[exchange.toUpperCase() + "_API_SECRET"],
        ),
      );
      assert.equal((await cancelOrder(order.id)).dryRun, true);
      await assert.rejects(cancelOrder("123", live), /owned/);
      await cancelOrder(order.id, live);
      await assert.rejects(cancelOrder(order.id, live), /owned/);
      attribution(exchange, calls);
    },
  );
test("lock, account binding, failed cancellation and open cap fail closed", async (t) => {
  const journal = setup(t);
  configure("binance");
  const calls = intercept("binance");
  t.after(() => nock.cleanAll());
  const first = executeOrder(input, live);
  await assert.rejects(executeOrder(input, live), /EEXIST/);
  const { id } = await first;
  const original = process.env.BINANCE_API_KEY;
  configure("binance");
  await assert.rejects(cancelOrder(id, live), /Different account/);
  process.env.BINANCE_API_KEY = original;
  nock.cleanAll();
  nock(/.*/).delete(/.*/).reply(400);
  await assert.rejects(cancelOrder(id, live), /unconfirmed/);
  assert.equal(calls.length, 1);
  for (let i = 0; i < 2; i++) {
    nock(/.*/).post(/.*/).reply(503);
    await assert.rejects(executeOrder(input, live), /unconfirmed/);
  }
  assert.deepEqual(
    JSON.parse(journal()).map((e) => e.status),
    ["open", "pending", "pending"],
  );
  await assert.rejects(executeOrder(input, live), /Open order cap/);
});
test("session notional includes cancelled orders", async (t) => {
  setup(t);
  configure("binance");
  for (let i = 0; i < 2; i++) {
    intercept("binance");
    const order = await executeOrder({ ...input, price: "18000" }, live);
    await cancelOrder(order.id, live);
    nock.cleanAll();
  }
  await assert.rejects(
    executeOrder({ ...input, price: "20000" }, live),
    /Aggregate/,
  );
});
