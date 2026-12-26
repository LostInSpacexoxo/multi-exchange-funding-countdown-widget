#!/usr/bin/env node
import { parseArgs } from "node:util";
import { snapshot } from "./adapters.js";
import { type Exchange, exchanges } from "./core.js";
import { table, csv } from "./output.js";
import { planOrder, executeOrder, cancelOrder, OrderError } from "./orders.js";
import { serve } from "./server.js";

const help = `multi-exchange-funding-countdown-widget
  snapshot [--symbol BTC/USDT] [--notional-usd 10000] [--exchanges ${exchanges.join(",")}] [--fixture] [--json|--csv|--table]
  serve [--port 8787] [--symbol BTC/USDT] [--fixture]
  plan-order --exchange NAME --side buy|sell --price USD --quantity BASE [--symbol BTC/USDT]
  execute-order (same options) [--live]
  execute-order --cancel JOURNAL_ID [--live]
Dry run by default. Live Hyperliquid orders may set referral SIEBLY and approve a 0.1% builder fee.`;
const str = { type: "string" } as const;
const flag = { type: "boolean" } as const;
async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || args.includes("--help"))
    return console.log(help);
  if (command === "plan-order" || command === "execute-order") {
    const { values: v } = parseArgs({
      args,
      options: {
        symbol: str,
        exchange: str,
        side: str,
        price: str,
        quantity: str,
        cancel: str,
        live: flag,
      },
    });
    const opts = { live: v.live };
    if (command === "plan-order" && (v.live || v.cancel)) throw new Error();
    if (v.cancel !== undefined) {
      if (Object.keys(v).some((k) => !["cancel", "live"].includes(k)))
        throw new Error();
      console.log(JSON.stringify(await cancelOrder(v.cancel, opts)));
      return;
    }
    const input = {
      exchange: v.exchange as Exchange,
      symbol: v.symbol ?? "BTC/USDT",
      side: v.side as "buy" | "sell",
      price: v.price ?? "",
      quantity: v.quantity ?? "",
    };
    console.log(
      JSON.stringify(
        command === "plan-order"
          ? planOrder(input)
          : await executeOrder(input, opts),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "serve") {
    const { values: v } = parseArgs({
      args,
      options: { symbol: str, port: str, fixture: flag },
    });
    const server = await serve({
      symbol: v.symbol,
      port: Number(v.port ?? 8787),
      fixture: v.fixture,
    });
    const address = server.address();
    if (address && typeof address !== "string")
      console.log("http://127.0.0.1:" + address.port + "/");
    function stop() {
      server.close();
      server.closeAllConnections();
    }
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return;
  }
  if (command === "snapshot") {
    const { values: v } = parseArgs({
      args,
      options: {
        symbol: str,
        "notional-usd": str,
        exchanges: str,
        fixture: flag,
        json: flag,
        csv: flag,
        table: flag,
      },
    });
    if ([v.json, v.csv, v.table].filter(Boolean).length > 1) throw new Error();
    const result = await snapshot({
      symbol: v.symbol,
      notionalUsd: Number(v["notional-usd"] ?? 10000),
      exchanges: v.exchanges?.split(",") as Exchange[] | undefined,
      fixture: v.fixture,
    });
    console.log(
      v.json
        ? JSON.stringify(result, null, 2)
        : v.csv
          ? csv(result)
          : table(result),
    );
    if (!result.rows.length) process.exitCode = 1;
    return;
  }
  throw new Error();
}
main().catch((error) => {
  console.error(
    error instanceof OrderError
      ? error.message
      : "Command failed. Check options with --help.",
  );
  process.exitCode = 1;
});
