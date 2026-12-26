import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { serve, renderWidgetHtml } from "../dist/index.js";

test("read-only loopback routes and escaped HTML", async (t) => {
  const server = await serve({ fixture: true, port: 0, symbol: "ETH/USDT" });
  t.after(() => server.close());
  const { address, port } = server.address();
  assert.equal(address, "127.0.0.1");
  const url = "http://127.0.0.1:" + port;
  for (const route of ["/", "/iframe", "/widget.js", "/widget.css"])
    assert.equal((await fetch(url + route)).status, 200);
  assert.match(await (await fetch(url + "/iframe")).text(), /ETH\/USDT/);
  const response = await fetch(url + "/api/funding");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.has("access-control-allow-credentials"), false);
  const data = await response.json();
  assert.equal(data.fixture, true);
  assert.equal(data.rows.length, 10);
  assert.equal(
    (await fetch(url + "/api/funding", { method: "POST" })).status,
    405,
  );
  assert.equal((await fetch(url + "/api/funding?symbol=bad")).status, 400);
  assert.equal((await fetch(url + "/api/order")).status, 404);
  const req = request(url, { headers: { host: "example.org" } });
  req.end();
  const [res] = await once(req, "response");
  assert.equal(res.statusCode, 403);
  assert.throws(() => renderWidgetHtml({ symbol: '"><script>' }));
});
test("CLI snapshot formats respect filters and custom notional", () => {
  const run = (...args) =>
    execFileSync(
      process.execPath,
      [
        "dist/cli.js",
        "snapshot",
        "--fixture",
        "--exchanges",
        "binance",
        "--notional-usd",
        "20000",
        ...args,
      ],
      { encoding: "utf8" },
    );
  assert.equal(JSON.parse(run("--json")).rows[0].shortUsd, 2);
  assert.match(run("--csv"), /"binance","BTC\/USDT","fixture",20000/);
  assert.match(run("--table"), /FIXTURE/);
});
test("CLI shuts down on SIGTERM", async () => {
  const child = spawn(process.execPath, [
    "dist/cli.js",
    "serve",
    "--port",
    "0",
    "--fixture",
  ]);
  await once(child.stdout, "data");
  child.kill("SIGTERM");
  assert.deepEqual(await once(child, "exit"), [0, null]);
});
test("CLI guards live execution and explains the fee without echoing inputs", () => {
  const args = [
    "dist/cli.js",
    "execute-order",
    "--exchange",
    "hyperliquid",
    "--quantity",
    "0.001",
    "--price",
    "60000",
    "--side",
    "sell",
  ];
  const run = (...opts) =>
    spawnSync(process.execPath, [...args, ...opts], {
      encoding: "utf8",
      env: {},
    });
  const dry = run();
  assert.equal(JSON.parse(dry.stdout).dryRun, true);
  const live = run("--live");
  assert.equal(live.status, 1);
  assert.match(live.stderr, /referral SIEBLY.*0\.1% builder fee/);
  assert.match(live.stderr, /Missing environment credentials/);
  const bad = run("--unexpected", "example-value");
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr, /example-value/);
});
