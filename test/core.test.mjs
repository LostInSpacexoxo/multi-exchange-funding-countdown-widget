import assert from "node:assert/strict";
import test from "node:test";
import {
  calculate,
  countdown,
  fixture,
  compare,
  csvCell,
  snapshot,
  exchanges,
} from "../dist/index.js";

test("simple APR, basis points, and opposing cash flows", () => {
  const row = calculate({
    rate: -0.0001,
    intervalHours: 8,
    nextFundingTime: 1,
  });
  assert.equal(row.longUsd, 1);
  assert.equal(row.shortUsd, -1);
  assert.equal(row.bps, -1);
  assert.equal(row.percent, -0.01);
  assert.ok(Math.abs(row.apr + 10.95) < 1e-10);
  for (const intervalHours of [0, NaN, Infinity, -1])
    assert.throws(() => calculate({ ...row, intervalHours }));
  assert.throws(() => calculate(row, 0));
});
test("countdown rounds up and never goes negative", () => {
  assert.equal(countdown(3661001, 1), "01:01:01");
  assert.equal(countdown(2, 1), "00:00:01");
  assert.equal(countdown(1, 2), "00:00:00");
});
test("fixtures cover all exchanges and comparison uses interval-adjusted rates", async () => {
  const data = await snapshot({ fixture: true });
  assert.deepEqual(
    data.rows.map((r) => r.exchange),
    exchanges,
  );
  assert.deepEqual(data.errors, []);
  const { bestLong, bestShort, spread } = compare(data.rows);
  assert.ok(bestLong.apr < 0 && bestShort.apr > 0);
  assert.equal(spread, bestShort.apr - bestLong.apr);
  assert.equal(compare([bestShort]).bestLong, undefined);
  assert.deepEqual(
    fixture("BTC/USDT", 10000, 1),
    fixture("BTC/USDT", 10000, 1),
  );
  await assert.rejects(snapshot({ fixture: true, symbol: "../USDT" }));
});
test("protect spreadsheet strings and quote CSV fields", () => {
  for (const prefix of ["=", " +", "-", "@", "\r", "\t", "\n"])
    assert.ok(csvCell(prefix + "1").startsWith("\"'"));
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell(-12), "-12");
});
