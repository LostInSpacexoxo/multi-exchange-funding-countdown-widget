import { countdown, type Snapshot } from "./core.js";
export function csvCell(value: number | string) {
  if (typeof value === "number") return String(value);
  const prefix = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" : "";
  return '"' + prefix + value.replaceAll('"', '""') + '"';
}
export function csv(data: Snapshot) {
  const header = [
    "exchange",
    "symbol",
    "source",
    "notionalUsd",
    "intervalHours",
    "nextFundingTime",
    "estimated",
    "bps",
    "percent",
    "longUsd",
    "shortUsd",
    "apr",
  ];
  const rows = data.rows.map((r) => [
    r.exchange,
    data.symbol,
    data.fixture ? "fixture" : "public",
    data.notionalUsd,
    r.intervalHours,
    r.nextFundingTime,
    String(!!r.estimated),
    r.bps,
    r.percent,
    r.longUsd,
    r.shortUsd,
    r.apr,
  ]);
  for (const name of data.errors)
    rows.push([
      name,
      data.symbol,
      "unavailable",
      data.notionalUsd,
      ...Array(8).fill(""),
    ]);
  return [header, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
}
export function table(data: Snapshot) {
  const rows = data.rows.map((r) => [
    r.exchange,
    countdown(r.nextFundingTime, data.asOf) + (r.estimated ? "*" : ""),
    r.intervalHours + "h",
    r.bps.toFixed(3),
    r.percent.toFixed(5),
    r.longUsd.toFixed(2),
    r.shortUsd.toFixed(2),
    r.apr.toFixed(2),
  ]);
  rows.unshift([
    "Venue",
    "In",
    "Every",
    "bps",
    "Rate %",
    "Long $",
    "Short $",
    "APR %",
  ]);
  const widths = rows[0].map((_, i) =>
    Math.max(...rows.map((r) => r[i].length)),
  );
  return [
    `${data.fixture ? "FIXTURE" : "PUBLIC"}  ${data.symbol}  $${data.notionalUsd}`,
    ...rows.map((row) =>
      row
        .map((v, i) => (i ? v.padStart(widths[i]) : v.padEnd(widths[i])))
        .join("  "),
    ),
    ...data.errors.map((v) => v + " unavailable"),
    ...(data.rows.some((r) => r.estimated) ? ["* Estimated schedule"] : []),
  ].join("\n");
}
