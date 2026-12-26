import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { snapshot } from "./adapters.js";
import { normalizeSymbol, type Snapshot } from "./core.js";
import { renderWidgetHtml } from "./render.js";

export function createFundingServer(
  options: { symbol?: string; fixture?: boolean } = {},
) {
  const fallback = normalizeSymbol(options.symbol ?? "BTC/USDT");
  const assets = new Map(
    ["widget.js", "widget.css"].map((name) => [
      "/" + name,
      readFileSync(new URL("./widget/" + name, import.meta.url)),
    ]),
  );
  const cache = new Map<string, { expires: number; data: Promise<Snapshot> }>();
  return createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    function send(status: number, body: string | Buffer, type = "text/plain") {
      res.writeHead(status, { "Content-Type": type + "; charset=utf-8" });
      res.end(body);
    }
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ""))
      return send(403, "Forbidden");
    if (req.method !== "GET") return send(405, "GET only");
    try {
      const { pathname, searchParams } = new URL(
        req.url ?? "/",
        "http://127.0.0.1",
      );
      const asset = assets.get(pathname);
      if (asset)
        return send(
          200,
          asset,
          pathname.endsWith("js") ? "text/javascript" : "text/css",
        );
      if (!["/", "/iframe", "/api/funding"].includes(pathname))
        return send(404, "Not found");
      const symbol = normalizeSymbol(searchParams.get("symbol") ?? fallback);
      const fixture =
        options.fixture === true || searchParams.get("fixture") === "1";
      if (pathname !== "/api/funding")
        return send(200, renderWidgetHtml({ symbol, fixture }), "text/html");
      // Public GET only. Script embeds can run on a different local origin.
      res.setHeader("Access-Control-Allow-Origin", "*");
      let entry = cache.get(symbol);
      if (fixture)
        return send(
          200,
          JSON.stringify(await snapshot({ symbol, fixture })),
          "application/json",
        );
      for (const [key, value] of cache)
        if (value.expires <= Date.now()) cache.delete(key);
      if (!entry || entry.expires <= Date.now()) {
        if (cache.size >= 8) return send(429, "Retry later");
        entry = { expires: Date.now() + 15000, data: snapshot({ symbol }) };
        cache.set(symbol, entry);
      }
      const data = await entry.data;
      // Never reuse a snapshot across its first settlement boundary.
      entry.expires = Math.min(
        entry.expires,
        ...data.rows.map((r) => r.nextFundingTime),
      );
      send(200, JSON.stringify(data), "application/json");
    } catch {
      send(400, "Invalid request");
    }
  });
}
export async function serve(
  options: { port?: number; symbol?: string; fixture?: boolean } = {},
) {
  const server = createFundingServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 8787, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  return server;
}
