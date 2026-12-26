import {
  mountFundingCountdownWidget as mount,
  type WidgetOptions,
} from "./widget.js";
const script = document.currentScript as HTMLScriptElement | null;
const base = new URL(".", script?.src || document.baseURI);
function mountFundingCountdownWidget(
  el: HTMLElement,
  options: WidgetOptions = {},
) {
  return mount(el, {
    endpoint: new URL("api/funding", base).href,
    stylesheet: new URL("widget.css", base).href,
    ...options,
  });
}
Object.assign(window, { mountFundingCountdownWidget });
if (script && script.dataset.symbol) {
  const attach = () => {
    const el = document.createElement("div");
    if (script.parentNode === document.head) document.body.append(el);
    else script.after(el);
    mountFundingCountdownWidget(el, {
      symbol: script.dataset.symbol,
      refreshMs: Number(script.dataset.refreshMs) || 30000,
      fixture: script.dataset.fixture === "true",
      ...(script.dataset.endpoint ? { endpoint: script.dataset.endpoint } : {}),
    });
  };
  if (!document.body)
    document.addEventListener("DOMContentLoaded", attach, { once: true });
  else attach();
}
