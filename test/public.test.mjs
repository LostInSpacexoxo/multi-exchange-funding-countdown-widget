import test from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { snapshot, exchanges, HOUR } from "../dist/index.js";
if (!nock.isActive() || process.env.NOCK_OFF === "true")
  throw new Error("Offline SDK tests require active network interception");
nock.disableNetConnect();
const time = (Math.floor(Date.now() / HOUR) + 1) * HOUR;
const rate = "0.0001";
const responses = [
  [/premiumIndex/, { lastFundingRate: rate, nextFundingTime: time }],
  [/fundingInfo/, [{ symbol: "BTCUSDT", fundingIntervalHours: 4 }]],
  [
    /market\/tickers/,
    {
      retCode: 0,
      result: {
        list: [
          {
            fundingRate: rate,
            nextFundingTime: time,
            fundingIntervalHour: "4",
          },
        ],
      },
    },
  ],
  [
    /public\/funding-rate/,
    {
      code: "0",
      msg: "",
      data: [
        {
          fundingTime: time,
          nextFundingTime: time + 4 * HOUR,
          fundingRate: rate,
        },
      ],
    },
  ],
  [
    /info$/,
    [
      [
        "BTC",
        [
          ["Other", null],
          ["HlPerp", { fundingRate: rate, nextFundingTime: time }],
        ],
      ],
    ],
  ],
  [
    /current-fund-rate/,
    {
      code: "00000",
      data: [{ fundingRate: rate, nextUpdate: time, fundingRateInterval: "4" }],
    },
  ],
  [
    /contracts\/BTC_USDT/,
    {
      funding_rate: rate,
      funding_interval: 14400,
      funding_next_apply: time / 1000,
    },
  ],
  [
    /market\/funding-rate/,
    {
      code: "200000",
      data: {
        nextFundingRate: rate,
        currentGranularity: 4 * HOUR,
        fundingTime: time,
      },
    },
  ],
  [
    /tickers\/PF_XBTUSD/,
    {
      result: "success",
      ticker: { tag: "perpetual", markPrice: 10000, fundingRatePrediction: 1 },
    },
  ],
  [
    /swap_funding_rate/,
    {
      status: "ok",
      data: {
        funding_rate: rate,
        funding_time: time,
        next_funding_time: time + 4 * HOUR,
      },
    },
  ],
  [
    /market\/products\/BTC-PERP-INTX/,
    {
      product_id: "BTC-PERP-INTX",
      future_product_details: {
        perpetual_details: {
          funding_rate: rate,
          funding_time: new Date(time).toISOString(),
        },
      },
    },
  ],
];
test("all ten SDKs make keyless requests and normalize the correct interval", async () => {
  for (const [path, body] of responses) {
    const scope = nock(/.*/, {
      badheaders: [
        "authorization",
        "api-key",
        "api-sign",
        "x-mbx-apikey",
        "x-bapi-api-key",
        "kc-api-key",
        "access-key",
      ],
    });
    scope[path.source === "info$" ? "post" : "get"](path).reply(
      200,
      function () {
        return body;
      },
    );
  }
  const data = await snapshot();
  assert.deepEqual(data.errors, []);
  assert.equal(data.rows.length, exchanges.length);
  for (const row of data.rows) {
    assert.equal(row.rate, +rate);
    assert.equal(row.nextFundingTime, time);
    assert.equal(
      row.intervalHours,
      ["hyperliquid", "kraken", "coinbase"].includes(row.exchange) ? 1 : 4,
    );
  }
});
test("unavailable and malformed responses stay isolated", async () => {
  nock(/.*/)
    .get(/products/)
    .reply(404);
  nock(/.*/)
    .get(/contracts/)
    .reply(200, {
      funding_rate: "",
      funding_interval: 3600,
      funding_next_apply: time / 1000,
    });
  nock(/.*/)
    .get(/market\/tickers/)
    .reply(200, responses[2][1]);
  const data = await snapshot({ exchanges: ["coinbase", "gateio", "bybit"] });
  assert.deepEqual(data.errors, ["coinbase", "gateio"]);
  assert.equal(data.rows[0].exchange, "bybit");
});
test("Coinbase global public ticker supports the linear USDC perpetual", async () => {
  nock(/.*/, { badheaders: ["authorization"] })
    .post(
      /api\/v2$/,
      (b) =>
        b.method === "public/ticker" &&
        b.params.instrument_name === "BTC_USDC-PERPETUAL",
    )
    .reply(200, { result: { funding_8h: 0.0003 } });
  const {
    rows: [row],
  } = await snapshot({ exchanges: ["coinbase"] });
  assert.equal(row.intervalHours, 8);
  assert.equal(row.estimated, true);
  assert.equal(row.rate, 0.0003);
});
test("HTX and Bybit derive intervals from public metadata when ticker fields are absent", async () => {
  nock(/.*/)
    .get(/swap_funding_rate/)
    .reply(200, {
      status: "ok",
      data: { funding_rate: rate, funding_time: time },
    });
  nock(/.*/)
    .get(/swap_historical_funding_rate/)
    .reply(200, {
      status: "ok",
      data: { data: [{ funding_time: time - 2 * HOUR }] },
    });
  nock(/.*/)
    .get(/market\/tickers/)
    .reply(200, {
      retCode: 0,
      result: { list: [{ fundingRate: rate, nextFundingTime: time }] },
    });
  nock(/.*/)
    .get(/instruments-info/)
    .reply(200, { retCode: 0, result: { list: [{ fundingInterval: 240 }] } });
  const { rows } = await snapshot({ exchanges: ["htx", "bybit"] });
  assert.deepEqual(
    rows.map((r) => r.intervalHours),
    [2, 4],
  );
  assert.equal(rows[0].estimated, true);
});
