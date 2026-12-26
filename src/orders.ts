import { scale, units } from "./decimal.js";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  rmdirSync,
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { exchanges, normalizeSymbol, type Exchange } from "./core.js";
import { instrument } from "./adapters.js";
import { routeOrder } from "./routes.js";

export class OrderError extends Error {}
export const liveNotice =
  "LIVE: Hyperliquid SDK may set referral SIEBLY and auto-approve a 0.1% builder fee on fills.";
export const limits = Object.freeze({
  orderUsd: 250,
  sessionUsd: 500,
  dayUsd: 1000,
  open: 3,
});
export interface OrderInput {
  exchange: Exchange;
  symbol: string;
  side: "buy" | "sell";
  price: string;
  quantity: string;
}
export interface Plan extends OrderInput {
  instrument: string;
  notionalUsd: number;
  type: "limit";
}
export function planOrder({
  exchange,
  symbol,
  side,
  price,
  quantity,
}: OrderInput): Plan {
  if (!exchanges.includes(exchange) || !["buy", "sell"].includes(side))
    throw new OrderError("Invalid order");
  symbol = normalizeSymbol(symbol);
  // Round up to cents for conservative accounting, including sub-cent orders.
  const cents =
    (units(price) * units(quantity) * 100n + scale * scale - 1n) /
    (scale * scale);
  if (cents > BigInt(limits.orderUsd * 100))
    throw new OrderError("Per-order cap exceeded");
  return {
    exchange,
    symbol,
    side,
    quantity,
    price,
    instrument: instrument(exchange, symbol),
    type: "limit",
    notionalUsd: Number(cents) / 100,
  };
}
function credentials(exchange: Exchange) {
  if (
    Object.keys(process.env).some(
      (k) =>
        /^(BITGET|BYBIT|CB|GATE|HTX|KRAKEN|KUCOIN)TRACE$/.test(k) &&
        process.env[k],
    )
  )
    throw new OrderError("Disable SDK tracing before live use");

  function env(key: string) {
    const value = process.env[exchange.toUpperCase() + "_" + key];
    if (!value?.trim()) throw new OrderError("Missing environment credentials");
    return value;
  }
  const hl = exchange === "hyperliquid";
  const apiKey = hl ? env("ACCOUNT_ADDRESS") : env("API_KEY");
  const apiSecret = hl ? env("PRIVATE_KEY") : env("API_SECRET");
  const apiPass = ["kucoin", "okx", "bitget"].includes(exchange)
    ? env("PASSPHRASE")
    : undefined;
  return { apiKey, apiSecret, apiPass };
}
interface Entry {
  id: string;
  owner: string;
  plan: Plan;
  day: string;
  status: "pending" | "open" | "cancelled";
  orderId?: string;
}
let spentCents = 0;
function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}
async function withJournal<T>(
  action: (entries: Entry[], save: () => void) => Promise<T>,
) {
  const dir = join(homedir(), ".funding-countdown");
  const lock = join(dir, "lock");
  const file = join(dir, "orders.json");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  mkdirSync(lock, { mode: 0o700 });
  try {
    const entries: Entry[] = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : [];
    if (!Array.isArray(entries)) throw new OrderError("Invalid journal");
    for (const entry of entries) {
      if (
        !validId(entry.id) ||
        !validId(entry.owner) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
        !["pending", "open", "cancelled"].includes(entry.status) ||
        entry.plan.notionalUsd !== planOrder(entry.plan).notionalUsd
      )
        throw new OrderError("Invalid journal");
    }
    function save() {
      const tmp = file + "." + randomUUID();
      writeFileSync(tmp, JSON.stringify(entries, null, 2), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      renameSync(tmp, file);
    }
    return await action(entries, save);
  } finally {
    rmdirSync(lock);
  }
}
function identity(key: string) {
  return createHash("sha256").update(key).digest("hex");
}
export async function executeOrder(
  input: OrderInput,
  options: { live?: boolean } = {},
) {
  const plan = planOrder(input);
  if (options.live !== true) return { dryRun: true as const, plan };
  console.error(liveNotice);
  const auth = credentials(plan.exchange);
  return withJournal(async (entries, save) => {
    const day = new Date().toISOString().slice(0, 10);
    const cents = Math.round(plan.notionalUsd * 100);
    const today = entries
      .filter((e) => e.day === day)
      .reduce((sum, e) => sum + Math.round(e.plan.notionalUsd * 100), 0);
    if (
      today + cents > limits.dayUsd * 100 ||
      spentCents + cents > limits.sessionUsd * 100
    )
      throw new OrderError("Aggregate notional cap exceeded");
    if (entries.filter((e) => e.status !== "cancelled").length >= limits.open)
      throw new OrderError("Open order cap exceeded");
    const entry: Entry = {
      id: randomUUID(),
      plan,
      owner: identity(auth.apiKey),
      day,
      status: "pending",
    };
    entries.push(entry);
    save();
    spentCents += cents;
    try {
      const id = await routeOrder(plan, auth);
      if (!validId(id)) throw new OrderError();
      entry.orderId = id;
      entry.status = "open";
      save();
      return { dryRun: false as const, plan, id: entry.id };
    } catch {
      throw new OrderError(
        "Order unconfirmed. Reconcile the journal before retrying.",
      );
    }
  });
}
export async function cancelOrder(
  id: string,
  options: { live?: boolean } = {},
) {
  if (!validId(id)) throw new OrderError("Invalid journal ID");
  if (options.live === true) console.error(liveNotice);
  return withJournal(async (entries, save) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry || entry.status !== "open" || !validId(entry.orderId))
      throw new OrderError("No owned open order");
    if (options.live !== true) return { dryRun: true, id };
    const plan = planOrder(entry.plan);
    const auth = credentials(plan.exchange);
    if (entry.owner !== identity(auth.apiKey))
      throw new OrderError("Different account");
    try {
      const cancelled = await routeOrder(plan, auth, entry.orderId);
      if (cancelled !== true) throw new OrderError();
    } catch {
      throw new OrderError("Cancellation unconfirmed");
    }
    entry.status = "cancelled";
    save();
    return { dryRun: false, id };
  });
}
