import {
  venues,
  exchanges,
  fixture,
  normalizeSymbol,
  compare,
  countdown,
  calculate,
  type Exchange,
  type Row,
  type Snapshot,
} from "./core.js";

export interface WidgetOptions {
  symbol?: string;
  refreshMs?: number;
  fixture?: boolean;
  endpoint?: string;
  stylesheet?: string;
  exchanges?: Exchange[];
}
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text = "",
) {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
function svg(tag: string, attrs: Record<string, string | number>) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs))
    node.setAttribute(name, String(value));
  return node;
}
const icons = {
  clock: "M12 3a9 9 0 1 1-9 9 M12 7v5l3 2 M4 4h3v3 M7 4L3 8",
  refresh:
    "M20 5v6h-6 M4 19v-6h6 M5 9a7.5 7.5 0 0 1 14-1l1 3 M4 13l1 3a7.5 7.5 0 0 0 14-1",
  filter:
    "M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  down: "M5 5l14 14m-11 0h11V8",
  up: "M5 19L19 5M8 5h11v11",
  spread: "M3 8h17l-4-4M21 16H4l4 4",
};
function icon(key: keyof typeof icons) {
  const node = svg("svg", {
    viewBox: "0 0 24 24",
    width: 18,
    height: 18,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.9,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  node.append(svg("path", { d: icons[key] }));
  return node;
}
function chart(row: Row, max: number) {
  const value = row.apr;
  const box = el("div", "chart " + (value < 0 ? "negative" : "positive"));
  const plot = svg("svg", {
    viewBox: "0 0 140 24",
    role: "img",
    "aria-label": value.toFixed(2) + "% simple annualised funding",
    preserveAspectRatio: "none",
  });
  const width = (Math.abs(value) * 69) / max;
  plot.append(
    svg("rect", {
      x: value < 0 ? 70 - width : 70,
      y: 7,
      width,
      height: 10,
      rx: 3,
      fill: "currentColor",
    }),
    svg("path", { d: "M70 1V23", stroke: "#c3cad6" }),
  );
  box.append(plot, el("b", "", signed(value, 2) + "%"));
  return box;
}
const signed = (n: number, d: number) => (n > 0 ? "+" : "") + n.toFixed(d);
const dollars = (n: number) =>
  (n < 0 ? "−" : n > 0 ? "+" : "") + "$" + Math.abs(n).toFixed(2);
const marks: Record<Exchange, string> = {
  binance: "❖",
  bybit: "BY",
  okx: "OK",
  hyperliquid: "∿",
  bitget: "⇆",
  gateio: "G",
  kucoin: "K",
  kraken: "⋒",
  htx: "H",
  coinbase: "C",
};
function brand(name: Exchange) {
  const node = el("span", "brand", venues[name]);
  const mark = el("i", name, marks[name]);
  mark.setAttribute("aria-hidden", "true");
  node.prepend(mark);
  return node;
}
export function mountFundingCountdownWidget(
  host: HTMLElement,
  options: WidgetOptions = {},
) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const link = el("link");
  link.rel = "stylesheet";
  link.href = options.stylesheet ?? "./widget.css";
  const app = el("section", "app");
  root.replaceChildren(link, app);
  const header = el("header");
  const logo = el("span", "logo");
  logo.append(icon("clock"));
  const heading = el("h1", "", "Funding clock");
  const badge = el("span", "badge", "Loading");
  badge.setAttribute("role", "status");
  const controls = el("div", "controls");
  const select = el("select");
  select.ariaLabel = "Perpetual symbol";
  const initial = normalizeSymbol(options.symbol ?? "BTC/USDT");
  for (const pair of new Set([initial, "BTC/USDT", "ETH/USDT", "SOL/USDT"]))
    select.add(new Option(pair, pair));
  const filters = el("details");
  const summary = el("summary");
  const panel = el("div", "panel");
  const active = new Set(options.exchanges ?? exchanges);
  const count = el("span");
  summary.append(icon("filter"), count);
  filters.append(summary, panel);
  for (const name of exchanges) {
    const label = el("label");
    const check = el("input");
    check.type = "checkbox";
    check.checked = active.has(name);
    check.onchange = () => {
      if (check.checked) active.add(name);
      else active.delete(name);
      render();
    };
    label.append(check, venues[name]);
    panel.append(label);
  }
  const reload = el("button");
  reload.type = "button";
  reload.title = "Refresh funding";
  reload.append(icon("refresh"));
  controls.append(select, filters, reload);
  header.append(logo, heading, badge, controls);
  const cards = el("div", "cards");
  const grid = el("div", "grid");
  const footer = el("footer");
  app.append(header, cards, grid, footer);
  let data: Snapshot | undefined;
  let fallback = false;
  let clocks: { node: HTMLElement; time: number }[] = [];
  function tick() {
    for (const { node, time } of clocks) node.textContent = countdown(time);
  }
  function render() {
    count.textContent = "Venues · " + active.size;
    cards.replaceChildren();
    grid.replaceChildren();
    footer.replaceChildren();
    clocks = [];
    if (!data) return;
    const rows = data.rows
      .filter((r) => active.has(r.exchange))
      .sort((a, b) => a.nextFundingTime - b.nextFundingTime || b.apr - a.apr);
    const errors = data.errors.filter((x) => active.has(x));
    const { bestLong, bestShort, spread } = compare(rows);
    function card(
      text: string,
      kind: "down" | "up" | "spread",
      amount: string,
      caption: string,
    ) {
      const box = el("article", kind);
      const label = el("div", "label", text);
      label.prepend(icon(kind));
      box.append(
        label,
        el("strong", "", amount),
        el("span", "caption", caption),
      );
      cards.append(box);
    }
    card(
      "Best long carry",
      "down",
      bestLong ? venues[bestLong.exchange] : "—",
      bestLong ? signed(bestLong.apr, 2) + "% APR" : "No negative rate",
    );
    card(
      "Best short carry",
      "up",
      bestShort ? venues[bestShort.exchange] : "—",
      bestShort ? signed(bestShort.apr, 2) + "% APR" : "No positive rate",
    );
    card(
      "Funding spread",
      "spread",
      rows.length > 1 ? spread.toFixed(2) + "%" : "—",
      "Annualised",
    );
    const head = el("div", "row head");
    for (const title of [
      "Exchange",
      "Settlement ↓",
      "Rate / bps",
      "Long",
      "Short",
      "Funding APR",
    ])
      head.append(el("span", "", title));
    grid.append(head);
    const max = Math.max(0.001, ...rows.map((r) => Math.abs(r.apr)));
    for (const row of rows) {
      const line = el("div", "row");
      const timer = el(
        "time",
        row.nextFundingTime === rows[0].nextFundingTime ? "first" : "",
      );
      timer.dateTime = new Date(row.nextFundingTime).toISOString();
      timer.title = timer.dateTime;
      clocks.push({ node: timer, time: row.nextFundingTime });
      const settlement = el("div", "settlement");
      settlement.append(
        timer,
        el("small", "", row.intervalHours + "h" + (row.estimated ? "*" : "")),
      );
      const rate = el("div", "rate", signed(row.percent, 5) + "%");
      rate.append(el("small", "", signed(row.bps, 3) + " bps"));
      const cash = (label: string, n: number) => {
        const cell = el("div", "cash", dollars(n));
        cell.dataset.label = label;
        return cell;
      };
      line.append(
        brand(row.exchange),
        settlement,
        rate,
        cash("Long", row.longUsd),
        cash("Short", row.shortUsd),
        chart(row, max),
      );
      grid.append(line);
    }
    if (!active.size)
      grid.append(el("p", "", "Select a venue to compare funding."));
    for (const name of errors) {
      const line = el("div", "row unavailable");
      line.append(brand(name), el("span", "", "Funding unavailable"));
      grid.append(line);
    }
    tick();
    footer.append(
      el(
        "span",
        "",
        "Next payment per $10,000 · Simple APR" +
          (rows.some((r) => r.estimated) ? " · * Estimated schedule" : ""),
      ),
      el(
        "span",
        "",
        new Date(data.asOf).toLocaleTimeString("en-GB", { timeZone: "UTC" }) +
          " UTC",
      ),
    );
  }
  let request: AbortController | undefined;
  let disposed = false;
  async function refresh() {
    if (disposed) return;
    request?.abort();
    const controller = (request = new AbortController());
    const symbol = select.value;
    reload.disabled = true;
    if (data?.symbol !== symbol) {
      data = undefined;
      render();
      badge.textContent = "Loading";
    }
    const timeout = setTimeout(() => controller.abort(), 12500);
    try {
      fallback = false;
      if (options.fixture) data = fixture(symbol);
      else {
        const url = new URL(
          options.endpoint ?? "./api/funding",
          document.baseURI,
        );
        url.searchParams.set("symbol", symbol);
        const res = await fetch(url, {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!res.ok) throw new Error();
        const result: Snapshot = await res.json();
        if (request !== controller || disposed) return;
        if (
          result.symbol !== symbol ||
          !result.rows.length ||
          !Number.isFinite(result.asOf)
        )
          throw new Error();
        const rows: Row[] = [];
        for (const row of result.rows) {
          try {
            if (
              !exchanges.includes(row.exchange) ||
              row.nextFundingTime <= Date.now()
            )
              throw new Error();
            if (
              row.nextFundingTime > Date.now() + 86400000 ||
              rows.some((r) => r.exchange === row.exchange)
            )
              continue;
            rows.push({ ...calculate(row), exchange: row.exchange });
          } catch {
            continue;
          }
        }
        if (!rows.length) throw new Error();
        data = {
          ...result,
          rows,
          errors: exchanges.filter((x) => !rows.some((r) => r.exchange === x)),
        };
      }
    } catch {
      if (request !== controller || disposed) return;
      data = fixture(symbol);
      fallback = true;
    } finally {
      clearTimeout(timeout);
    }
    if (!data || disposed) return;
    badge.className = "badge" + (data.fixture ? " sample" : "");
    badge.textContent = fallback
      ? "Offline · fixture"
      : data.fixture
        ? "Fixture"
        : data.errors.length
          ? "Partial"
          : "Live";
    reload.disabled = false;
    render();
  }
  select.onchange = () => void refresh();
  reload.onclick = () => void refresh();
  app.onclick = (e) => {
    if (!filters.contains(e.target as Node)) filters.open = false;
  };
  const clock = setInterval(() => {
    tick();
    if (!reload.disabled && clocks.some((c) => c.time <= Date.now()))
      void refresh();
  }, 1000);
  const poll = setInterval(
    () => {
      if (!reload.disabled) void refresh();
    },
    Math.max(5000, options.refreshMs || 30000),
  );
  void refresh();
  return {
    refresh,
    destroy() {
      disposed = true;
      clearInterval(clock);
      clearInterval(poll);
      request?.abort();
      root.replaceChildren();
    },
  };
}
