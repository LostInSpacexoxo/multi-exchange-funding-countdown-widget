import { USDMClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as OKX } from "okx-api";
import { RestClientV2 } from "bitget-api";
import { RestClient as Gate } from "gateio-api";
import { UnifiedAPIClient } from "kucoin-api";
import {
  CBAdvancedTradeClient,
  CBAdvancedTradeGlobalClient,
} from "coinbase-api";
import { DerivativesClient } from "@siebly/kraken-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { FuturesClient as HTX } from "@siebly/htx-api";
import {
  calculate,
  exchanges,
  fixture,
  HOUR,
  normalizeSymbol,
  notional,
  type Exchange,
  type Quote,
  type Snapshot,
} from "./core.js";

export function instrument(exchange: Exchange, pair: string) {
  const base = normalizeSymbol(pair).split("/")[0];
  switch (exchange) {
    case "kucoin":
      return (base === "BTC" ? "XBT" : base) + "USDTM";
    case "kraken":
      return "PF_" + (base === "BTC" ? "XBT" : base) + "USD";
    case "coinbase":
      return base + "_USDC-PERPETUAL";
    case "okx":
      return base + "-USDT-SWAP";
    case "gateio":
      return base + "_USDT";
    case "htx":
      return base + "-USDT";
    case "hyperliquid":
      return base;
    default:
      return base + "USDT";
  }
}
function number(value: unknown) {
  if (typeof value === "number" || (typeof value === "string" && value.trim()))
    return Number(value);
  throw new Error("Missing number");
}
function quote(
  rate: unknown,
  hours: unknown,
  time: unknown,
  estimated = false,
): Quote {
  const q = {
    rate: number(rate),
    intervalHours: number(hours),
    nextFundingTime: number(time),
    estimated,
  };
  calculate(q);
  return q;
}
const nextHour = () => (Math.floor(Date.now() / HOUR) + 1) * HOUR;

export type FundingAdapter = (pair: string) => Promise<Quote>;
export const binance: FundingAdapter = async (pair) => {
  const symbol = instrument("binance", pair);
  const api = new USDMClient({}, { timeout: 4700 });
  const [p, overrides] = await Promise.all([
    api.getMarkPrice({ symbol }),
    api.getFundingRates(),
  ]);
  return quote(
    p.lastFundingRate,
    overrides.find((x) => x.symbol === symbol)?.fundingIntervalHours ?? 8,
    p.nextFundingTime,
  );
};
export const bybit: FundingAdapter = async (pair) => {
  const symbol = instrument("bybit", pair);
  const api = new RestClientV5({}, { timeout: 4700 });
  const {
    result: {
      list: [p],
    },
  } = await api.getTickers({ category: "linear", symbol });
  const hours =
    p.fundingIntervalHour ||
    (await api.getInstrumentsInfo({ category: "linear", symbol })).result
      .list[0].fundingInterval / 60;
  return quote(p.fundingRate, hours, p.nextFundingTime);
};
export const okx: FundingAdapter = async (pair) => {
  const [p] = await new OKX({}, { timeout: 4700 }).getFundingRate({
    instId: instrument("okx", pair),
  });
  return quote(
    p.fundingRate,
    (+p.nextFundingTime - +p.fundingTime) / HOUR,
    p.fundingTime,
  );
};
export const bitget: FundingAdapter = async (pair) => {
  const symbol = instrument("bitget", pair);
  const {
    data: [p],
  } = await new RestClientV2(
    {},
    { timeout: 4700 },
  ).getFuturesCurrentFundingRate({ symbol, productType: "USDT-FUTURES" });
  return quote(p.fundingRate, p.fundingRateInterval, p.nextUpdate);
};
export const gateio: FundingAdapter = async (pair) => {
  const p = await new Gate({}, { timeout: 4700 }).getFuturesContract({
    settle: "usdt",
    contract: instrument("gateio", pair),
  });
  return quote(
    p.funding_rate,
    number(p.funding_interval) / 3600,
    number(p.funding_next_apply) * 1000,
  );
};
export const kucoin: FundingAdapter = async (pair) => {
  const symbol = instrument("kucoin", pair);
  const { data } = await new UnifiedAPIClient(
    {},
    { timeout: 4700 },
  ).getCurrentFundingRate({ symbol });
  const p = Array.isArray(data)
    ? data.find((row) => row.symbol === symbol)
    : data;
  return quote(
    p?.nextFundingRate,
    number(p?.currentGranularity) / HOUR,
    p?.fundingTime,
  );
};
export const coinbase: FundingAdapter = async (pair) => {
  const instrument_name = instrument("coinbase", pair);
  try {
    const ticker = await new CBAdvancedTradeGlobalClient(
      {},
      { timeout: 4700 },
    ).getTicker({ instrument_name });
    const step = 8 * HOUR;
    return quote(
      ticker.funding_8h ?? ticker.current_funding,
      8,
      (Math.floor(Date.now() / step) + 1) * step,
      true,
    );
  } catch {
    // Older Advanced Trade listings can still expose perpetual details.
    return coinbaseProduct(pair);
  }
};
async function coinbaseProduct(pair: string) {
  const product_id = normalizeSymbol(pair).split("/")[0] + "-PERP-INTX";

  const product = await new CBAdvancedTradeClient(
    {},
    { timeout: 4700 },
  ).getPublicProduct({ product_id });
  const p = product.future_product_details?.perpetual_details;
  if (!p || product.product_id !== product_id)
    throw new Error("No public perpetual");
  const time = Date.parse(p.funding_time);
  return quote(
    p.funding_rate,
    1,
    time > Date.now() ? time : nextHour(),
    !(time > Date.now()),
  );
}
export const kraken: FundingAdapter = async (pair) => {
  const { ticker: p } = await new DerivativesClient(
    {},
    { timeout: 4700 },
  ).getTicker({ symbol: instrument("kraken", pair) });
  if (p.suspended || p.tag !== "perpetual")
    throw new Error("Unavailable market");
  // PF contracts report absolute payments in quote currency per base unit.
  const rate =
    p.relativeFundingRatePrediction ??
    p.relativeFundingRate ??
    number(p.fundingRatePrediction ?? p.fundingRate) / number(p.markPrice);
  return quote(rate, 1, nextHour(), true);
};
export const hyperliquid: FundingAdapter = async (pair) => {
  const coin = instrument("hyperliquid", pair);
  const data = await new Hyperliquid(
    {},
    { timeout: 4700 },
  ).getPredictedFundingRates();
  const p = data
    .find(([name]) => name === coin)?.[1]
    .find(([name]) => name === "HlPerp")?.[1];
  if (!p) throw new Error("Unknown perpetual");
  const estimated = p.nextFundingTime <= Date.now();
  return quote(
    p.fundingRate,
    p.fundingIntervalHours ?? 1,
    estimated ? nextHour() : p.nextFundingTime,
    estimated,
  );
};
export const htx: FundingAdapter = async (pair) => {
  const contract_code = instrument("htx", pair);
  const api = new HTX({}, { timeout: 4700 });
  const { data: p } = await api.getLinearSwapFundingRate({ contract_code });
  const time = number(p.funding_time);
  if (p.next_funding_time && +p.next_funding_time > time)
    return quote(p.funding_rate, (+p.next_funding_time - time) / HOUR, time);
  const history = await api.getLinearSwapHistoricalFundingRate({
    contract_code,
    page_size: 2,
  });
  const previous = history.data.data.find((x) => +x.funding_time < time);
  return quote(
    p.funding_rate,
    (time - number(previous?.funding_time)) / HOUR,
    time,
    true,
  );
};
export const adapters: Record<Exchange, FundingAdapter> = {
  binance,
  bybit,
  okx,
  bitget,
  gateio,
  kucoin,
  coinbase,
  kraken,
  hyperliquid,
  htx,
};
export interface SnapshotOptions {
  symbol?: string;
  notionalUsd?: number;
  exchanges?: Exchange[];
  fixture?: boolean;
}
async function fetchQuote(exchange: Exchange, symbol: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const q = await Promise.race([
      adapters[exchange](symbol),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timeout")), 10000);
      }),
    ]);
    if (
      q.nextFundingTime <= Date.now() ||
      q.nextFundingTime > Date.now() + 24 * HOUR
    )
      throw new Error("Stale funding");
    return q;
  } finally {
    clearTimeout(timer);
  }
}
export async function snapshot(
  options: SnapshotOptions = {},
): Promise<Snapshot> {
  const symbol = normalizeSymbol(options.symbol ?? "BTC/USDT");
  const notionalUsd = notional(options.notionalUsd ?? 10000);
  const selected = [...new Set(options.exchanges ?? exchanges)];
  if (!selected.length || selected.some((x) => !exchanges.includes(x)))
    throw new Error("Invalid exchanges");
  if (options.fixture) {
    const result = fixture(symbol, notionalUsd);
    result.rows = result.rows.filter((x) => selected.includes(x.exchange));
    return result;
  }
  const results = await Promise.allSettled(
    selected.map(async (exchange) => ({
      exchange,
      ...calculate(await fetchQuote(exchange, symbol), notionalUsd),
    })),
  );
  const data: Snapshot = {
    symbol,
    notionalUsd,
    fixture: false,
    asOf: Date.now(),
    rows: [],
    errors: [],
  };
  results.forEach((result, i) => {
    if (result.status === "fulfilled") data.rows.push(result.value);
    else data.errors.push(selected[i]);
  });
  return data;
}
