export const venues = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  hyperliquid: "Hyperliquid",
  bitget: "Bitget",
  gateio: "Gate.io",
  kucoin: "KuCoin",
  kraken: "Kraken",
  htx: "HTX",
  coinbase: "Coinbase",
} as const;
export type Exchange = keyof typeof venues;
export const exchanges = Object.keys(venues) as Exchange[];
export const HOUR = 3600000;
export interface Quote {
  rate: number;
  intervalHours: number;
  nextFundingTime: number;
  estimated?: boolean;
}
export interface Row extends Quote {
  exchange: Exchange;
  bps: number;
  percent: number;
  apr: number;
  longUsd: number;
  shortUsd: number;
}
export interface Snapshot {
  symbol: string;
  notionalUsd: number;
  asOf: number;
  fixture: boolean;
  rows: Row[];
  errors: Exchange[];
}
export function normalizeSymbol(input: string) {
  const symbol = input.toUpperCase();
  if (!/^[A-Z0-9]{2,12}\/USDT$/.test(symbol))
    throw new Error("Expected BASE/USDT");
  return symbol;
}
export function notional(value: number) {
  if (!Number.isFinite(value) || value <= 0 || value > 1e12)
    throw new Error("Invalid notional");
  return value;
}
export function calculate(q: Quote, notionalUsd = 10000) {
  const { rate, intervalHours, nextFundingTime } = q;
  if (
    !Number.isFinite(rate) ||
    Math.abs(rate) > 1 ||
    !Number.isFinite(intervalHours) ||
    !(intervalHours >= 1 / 60 && intervalHours <= 24) ||
    !Number.isSafeInteger(nextFundingTime) ||
    nextFundingTime <= 0
  )
    throw new Error("Invalid quote");
  const shortUsd = rate * notional(notionalUsd);
  return {
    ...q,
    bps: rate * 10000,
    percent: rate * 100,
    apr: (rate * 100 * 24 * 365) / intervalHours,
    longUsd: -shortUsd,
    shortUsd,
  };
}
export function countdown(time: number, now = Date.now()) {
  const s = Math.max(0, Math.ceil((time - now) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export function compare(rows: Row[]) {
  const sorted = [...rows].sort((a, b) => a.apr - b.apr);
  const low = sorted.at(0),
    high = sorted.at(-1);
  return {
    bestLong: low && low.apr < 0 ? low : undefined,
    bestShort: high && high.apr > 0 ? high : undefined,
    spread: low && high ? high.apr - low.apr : 0,
  };
}
export function fixture(
  symbol = "BTC/USDT",
  notionalUsd = 10000,
  now = Date.now(),
): Snapshot {
  symbol = normalizeSymbol(symbol);
  const samples: Record<Exchange, [number, number]> = {
    binance: [1, 8],
    bybit: [1.34, 8],
    okx: [-0.64, 8],
    hyperliquid: [0.26, 1],
    bitget: [0.56, 4],
    gateio: [-0.62, 4],
    kucoin: [0.94, 8],
    kraken: [-0.19, 1],
    htx: [1.56, 8],
    coinbase: [0.08, 1],
  };
  const factor = symbol === "BTC/USDT" ? 1 : symbol === "ETH/USDT" ? 0.8 : 1.2;
  const rows = exchanges.map((exchange) => {
    const [bps, intervalHours] = samples[exchange];
    const step = intervalHours * HOUR;
    return {
      exchange,
      ...calculate(
        {
          rate: (bps * factor) / 10000,
          intervalHours,
          nextFundingTime: (Math.floor(now / step) + 1) * step,
        },
        notionalUsd,
      ),
    };
  });
  return { symbol, notionalUsd, asOf: now, fixture: true, rows, errors: [] };
}
