# Multi-exchange funding countdown widget

```sh
npm install multi-exchange-funding-countdown-widget
npx multi-exchange-funding-countdown-widget serve --port 8787 --fixture
```

Open [the preview](http://127.0.0.1:8787/) with Node.js 22.14 or newer. The first example runs entirely on sample data. Omit `--fixture` for public quotes. The web page and proxy never need trading credentials.

> **Hyperliquid referral and 0.1% builder fee**
> Live trading uses the SDK's built-in SIEBLY referral. It can submit a referral, check builder approval and request approval automatically with an eligible signer. The builder fee is **0.1% of filled notional** when applied. The comparison excludes this fee. Review the [SDK's builder policy](https://github.com/sieblyio/hyperliquid-api) before enabling live orders.

## Install from GitHub

```sh
git clone https://github.com/LostInSpacexoxo/multi-exchange-funding-countdown-widget.git
cd multi-exchange-funding-countdown-widget
npm ci
npm run build
node dist/cli.js serve --port 8787 --fixture
```

## Take a snapshot

```sh
npx multi-exchange-funding-countdown-widget snapshot --symbol BTC/USDT --notional-usd 10000 --json
npx multi-exchange-funding-countdown-widget snapshot --symbol ETH/USDT --exchanges bybit,okx --csv
npx multi-exchange-funding-countdown-widget snapshot --fixture --exchanges binance,hyperliquid,kraken --table
```

Actual **fixture output** from the last command, with the clocks at the time of capture

```text
FIXTURE  BTC/USDT  $10000
Venue              In  Every     bps    Rate %  Long $  Short $   APR %
binance      01:18:19     8h   1.000   0.01000   -1.00     1.00   10.95
hyperliquid  00:18:19     1h   0.260   0.00260   -0.26     0.26   22.78
kraken       00:18:19     1h  -0.190  -0.00190    0.19    -0.19  -16.64
```

Table is the default. CSV quotes strings and guards against spreadsheet formulas. JSON returns `rows`, unavailable exchange IDs in `errors`, `asOf` in Unix milliseconds and a `fixture` flag. Live snapshots keep successful venues and exit nonzero if every venue fails.

### Reading the comparison

- Enter `BASE/USDT`. The widget offers BTC, ETH and SOL plus your initial symbol. It maps the base to the venue's linear perpetual, including USD on Kraken and USDC on Coinbase Global. Quote currencies and collateral differ.
- A rate of 0.0001 equals 0.01% or one basis point. The short payment is notional times the decimal rate. The long payment has the opposite sign. Positive amounts indicate receipts. See [Hyperliquid's funding explanation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding).
- Simple APR in percent equals `rate × 100 × 24 × 365 / intervalHours`. Carry cards rank negative and positive APR separately. Spread is the highest minus the lowest APR in percentage points. Quotes are projections, exclude fees, slippage and basis changes, and can change before settlement.
- The clock highlights the earliest visible boundary. An asterisk marks an estimated schedule. [Kraken](https://support.kraken.com/articles/4844359082772-linear-multi-collateral-derivatives-contract-specifications) accrues continuously, so its clock shows the hourly rate change and the payment represents one full hour. Hyperliquid uses the next UTC hour when its quote reports the current boundary. HTX can infer the interval from recent funding history.
- Following [Coinbase's derivatives migration](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/guides/derivatives/technical), the public Global ticker uses an estimated eight-hour boundary. An older public INTX product with perpetual details can supply an hourly fallback. Unlisted products, timeouts, regional restrictions and malformed responses can leave a venue unavailable.

## Embed

```sh
npx multi-exchange-funding-countdown-widget serve --port 8787 --symbol BTC/USDT
```

The server binds to `127.0.0.1`. Stop it with Ctrl+C. It serves a preview at `/`, an iframe at `/iframe`, two static assets and read-only `GET /api/funding?symbol=BTC%2FUSDT`. Add `&fixture=1` for sample data. The server coalesces public requests per symbol for 15 seconds. There are no trading routes.

Use one of these examples for a local page. For a hosted page, serve the contents of `dist/widget/` and a compatible read-only API on your own origin. Loopback refers to each visitor's computer. Browser security settings can block requests from remote pages to local services.

```html
<iframe title="Perpetual funding" width="100%" height="940"
  src="http://127.0.0.1:8787/iframe?symbol=BTC%2FUSDT"></iframe>
```

The script mounts beside its tag when `data-symbol` is present. The bundle loads its stylesheet into a shadow root. Use `data-fixture="true"` for offline samples or `data-endpoint` for a different public endpoint.

```html
<script src="http://127.0.0.1:8787/widget.js"
  data-symbol="BTC/USDT" data-refresh-ms="30000"></script>
```

Without `data-symbol`, mount manually. The refresh interval defaults to 30 seconds with a five-second minimum. The timers tick once per second. A complete feed failure displays **Offline · fixture**. Partial responses show unavailable venues separately.

```html
<div id="funding"></div>
<script src="http://127.0.0.1:8787/widget.js"></script>
<script>
  const widget = mountFundingCountdownWidget(document.querySelector('#funding'), {
    symbol: 'ETH/USDT',
    exchanges: ['binance', 'hyperliquid', 'kraken'],
    refreshMs: 30000
  })
  // Call widget.refresh() on demand and widget.destroy() on removal.
</script>
```

## Typed ESM

```js
import { snapshot, compare, adapters, countdown, renderWidgetHtml }
  from 'multi-exchange-funding-countdown-widget'

const data = await snapshot({ fixture: true })
console.log(compare(data.rows), countdown(data.rows[0].nextFundingTime))
console.log(Object.keys(adapters), renderWidgetHtml({ symbol: 'BTC/USDT' }))
```

Each adapter is also a named export with the exchange ID below. It takes a symbol and returns a promise for a decimal rate, interval in hours and next timestamp in milliseconds. Use `calculate(quote, notionalUsd)` for a single quote. The Node entry also exports `serve`, `planOrder`, `executeOrder` and `cancelOrder`.

## Optional order templates

```sh
npx multi-exchange-funding-countdown-widget plan-order --exchange binance --symbol BTC/USDT --side sell --price 60000 --quantity 0.001
npx multi-exchange-funding-countdown-widget execute-order --exchange binance --symbol BTC/USDT --side sell --price 60000 --quantity 0.001
npx multi-exchange-funding-countdown-widget execute-order --cancel "$JOURNAL_ID"
```

Both execution examples are dry runs. Supply your own limit price and base quantity as positive decimal strings with up to eight decimal places. A sell targets short carry and a buy targets long carry. Review existing positions, venue lot sizes and account modes first. An order can change an existing position. This helper submits one limit order and provides no automated hedge, fill tracking or exit.

Only `execute-order` accepts `--live`. In Node, the equivalent is passing `{ live: true }` as the second argument to `executeOrder(input)` or `cancelOrder(id)`. Either requires environment credentials. Keep them out of the browser and disable SDK tracing.

- Use the uppercase exchange ID with `_API_KEY` and `_API_SECRET` suffixes. Coinbase uses CDP credentials. Bitget, OKX and KuCoin additionally require `_PASSPHRASE`.
- Hyperliquid uses `HYPERLIQUID_ACCOUNT_ADDRESS` and `HYPERLIQUID_PRIVATE_KEY`. The referral and builder approval notice above applies.
- Caps are $250 per order, $500 per running process, $1,000 per UTC day and three outstanding journal entries. Accounting uses limit price times base quantity rounded up to cents. Contract-based orders require exact conversion using public metadata. Caps cover submissions through this local journal. They do not measure other accounts, external orders or actual fills.
- Live submissions reserve capacity under `~/.funding-countdown/orders.json` before sending. Save the returned local `id` as `JOURNAL_ID`. Cancellation requires an open entry and the same credential identity. Cancelled orders still count toward cumulative limits.
- Failed, ambiguous or already filled orders can keep a slot reserved. A crash can also leave a lock directory. Stop all writers and reconcile with exchange records before repairing a journal or removing a stale lock. Never retry an unconfirmed submission blindly.

## SDKs

The Siebly SDKs are easy to use here because they provide typed request and response models, handle venue-specific signing and supply reconnecting WebSocket clients for streaming integrations. This widget polls public REST endpoints. The optional order routes retain SDK broker, referral and builder attribution.

| Exchange ID | npm | GitHub |
| --- | --- | --- |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [htx-api](https://github.com/sieblyio/htx-api) |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [kraken-api](https://github.com/sieblyio/kraken-api) |
| binance | [binance](https://www.npmjs.com/package/binance) | [binance](https://github.com/sieblyio/binance) |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) | [bitget-api](https://github.com/sieblyio/bitget-api) |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) | [bybit-api](https://github.com/sieblyio/bybit-api) |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [coinbase-api](https://github.com/sieblyio/coinbase-api) |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) | [gateio-api](https://github.com/sieblyio/gateio-api) |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [kucoin-api](https://github.com/sieblyio/kucoin-api) |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) | [okx-api](https://github.com/sieblyio/okx-api) |

## Development

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

Offline tests mock exchange traffic, sign with ephemeral test material and exercise the loopback proxy. Set `CHROME_PATH` to a local Chrome or Chromium executable if browser detection skips the interaction test. Package verification needs npm registry access and tar.

The live check requires an explicit opt-in after building. `RUN_LIVE_TESTS=1 npm run test:live` requests public BTC data only, prints one result per venue and fails on any unavailable venue. Without the variable it exits nonzero before making requests.

[MIT license](LICENSE)
