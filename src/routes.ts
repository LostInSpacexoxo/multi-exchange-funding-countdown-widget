import { USDMClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as OKX } from "okx-api";
import { RestClientV2 } from "bitget-api";
import { RestClient as Gate } from "gateio-api";
import { FuturesClient as Kucoin } from "kucoin-api";
import { CBAdvancedTradeGlobalClient } from "coinbase-api";
import { DerivativesClient } from "@siebly/kraken-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { FuturesClient as HTX } from "@siebly/htx-api";
import { randomUUID } from "node:crypto";
import type { Plan } from "./orders.js";
import { units } from "./decimal.js";
const network = { timeout: 10000, maxRedirects: 0 };
function contracts(size: string, multiplier: unknown) {
  const unit = units(String(multiplier));
  const amount = units(size);
  if (amount % unit || amount / unit > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Invalid contract size");
  return Number(amount / unit);
}
function numericId(id: unknown) {
  if (typeof id === "string" && /^\d+$/.test(id)) return id;
  if (typeof id === "number" && Number.isSafeInteger(id) && id > 0)
    return String(id);
  throw new Error("Invalid order identifier");
}
export async function routeOrder(
  plan: Plan,
  auth: { apiKey: string; apiSecret: string; apiPass?: string },
  cancel?: string,
) {
  const { instrument: symbol, price, quantity, side, exchange } = plan;
  const buy = side === "buy";
  const { apiKey, apiSecret, apiPass } = auth;
  switch (exchange) {
    case "binance": {
      const api = new USDMClient(
        { api_key: apiKey, api_secret: apiSecret },
        network,
      );
      if (cancel)
        return (
          (await api.cancelOrder({ symbol, orderId: cancel })).status ===
          "CANCELED"
        );
      const result = await api.submitNewOrder({
        symbol,
        side: buy ? "BUY" : "SELL",
        type: "LIMIT",
        quantity: Number(quantity),
        price: Number(price),
        timeInForce: "GTC",
      });
      return numericId(result.orderId);
    }
    case "bybit": {
      const api = new RestClientV5({ key: apiKey, secret: apiSecret }, network);
      const base = { category: "linear", symbol } as const;
      if (cancel) {
        const params = { ...base, orderId: cancel };
        if ((await api.cancelOrder(params)).retCode !== 0) return false;
        // Acknowledgement is asynchronous. Release capacity only after confirmation.
        const history = await api.getHistoricOrders(params);
        return (
          history.retCode === 0 &&
          history.result.list.some(
            (x) => x.orderId === cancel && x.orderStatus === "Cancelled",
          )
        );
      }
      const result = await api.submitOrder({
        ...base,
        side: buy ? "Buy" : "Sell",
        orderType: "Limit",
        qty: quantity,
        price,
        timeInForce: "GTC",
      });
      return result.retCode === 0 && result.result.orderId;
    }
    case "bitget": {
      const api = new RestClientV2({ apiKey, apiSecret, apiPass }, network);
      const base = {
        symbol,
        productType: "USDT-FUTURES",
        marginCoin: "USDT",
      } as const;
      if (cancel)
        return (
          (await api.futuresCancelOrder({ ...base, orderId: cancel })).code ===
          "00000"
        );
      const result = await api.futuresSubmitOrder({
        ...base,
        marginMode: "isolated",
        orderType: "limit",
        side,
        price,
        size: quantity,
        force: "gtc",
      });
      return result.code === "00000" && result.data.orderId;
    }
    case "coinbase": {
      const api = new CBAdvancedTradeGlobalClient(
        { apiKey, apiSecret },
        network,
      );
      if (cancel) {
        const order = await api.cancelOrder({ order_id: cancel });
        return order.order_id === cancel && order.order_state === "cancelled";
      }
      const params = {
        instrument_name: symbol,
        type: "limit",
        amount: Number(quantity),
        price: Number(price),
        time_in_force: "good_til_day",
      } as const;
      const { order } = await (buy
        ? api.submitBuy(params)
        : api.submitSell(params));
      return ["open", "filled"].includes(order.order_state) && order.order_id;
    }
    case "kraken": {
      const api = new DerivativesClient({ apiKey, apiSecret }, network);
      if (cancel)
        return (
          (await api.cancelOrder({ order_id: cancel })).cancelStatus.status ===
          "cancelled"
        );
      const { sendStatus } = await api.submitOrder({
        symbol,
        orderType: "lmt",
        side,
        size: Number(quantity),
        limitPrice: Number(price),
      });
      return (
        ["placed", "partiallyFilled", "filled"].includes(sendStatus.status) &&
        sendStatus.order_id
      );
    }
    case "hyperliquid": {
      const api = new Hyperliquid(
        { privateKey: apiSecret, accountAddress: apiKey },
        network,
      );
      if (cancel) {
        const r = await api.cancelOrders({
          cancels: [{ a: symbol, o: Number(cancel) }],
        });
        return r.status === "ok" && r.response.data.statuses[0] === "success";
      }
      const r = await api.submitOrder({
        orders: [
          {
            a: symbol,
            b: buy,
            p: price,
            r: false,
            s: quantity,
            t: { limit: { tif: "Gtc" } },
          },
        ],
      });
      if (r.status !== "ok") return false;
      const status = r.response.data.statuses[0];
      if ("error" in status) return false;
      return numericId(
        "resting" in status ? status.resting.oid : status.filled.oid,
      );
    }
    case "okx": {
      const api = new OKX({ apiKey, apiSecret, apiPass }, network);
      if (cancel) {
        const params = { instId: symbol, ordId: cancel };
        if ((await api.cancelOrder(params))[0].sCode !== "0") return false;
        const [state] = await api.getOrderDetails(params);
        return state.ordId === cancel && state.state === "canceled";
      }
      const [meta] = await new OKX({}, network).getInstruments({
        instType: "SWAP",
        instId: symbol,
      });
      if (
        meta.instId !== symbol ||
        meta.ctValCcy !== plan.symbol.split("/")[0] ||
        Number(meta.ctMult) !== 1
      )
        throw new Error();
      const sz = String(contracts(quantity, meta.ctVal));
      const [r] = await api.submitOrder({
        instId: symbol,
        tdMode: "isolated",
        side,
        ordType: "limit",
        px: price,
        sz,
      });
      return r.sCode === "0" && r.ordId;
    }
    case "gateio": {
      const api = new Gate({ apiKey, apiSecret }, network);
      if (cancel)
        return (
          (await api.cancelFuturesOrder({ settle: "usdt", order_id: cancel }))
            .finish_as === "cancelled"
        );
      const base = { settle: "usdt", contract: symbol } as const;
      const meta = await new Gate({}, network).getFuturesContract(base);
      if (meta.name !== symbol) throw new Error();
      const size = contracts(quantity, meta.quanto_multiplier) * (buy ? 1 : -1);
      return numericId(
        (await api.submitFuturesOrder({ ...base, size, price, tif: "gtc" })).id,
      );
    }
    case "kucoin": {
      const api = new Kucoin(
        { apiKey, apiSecret, apiPassphrase: apiPass },
        network,
      );
      if (cancel)
        return (
          await api.cancelOrderById({ orderId: cancel })
        ).data.cancelledOrderIds.includes(cancel);
      const { data } = await new Kucoin({}, network).getSymbol({ symbol });
      if (data.symbol !== symbol || data.isInverse !== false) throw new Error();
      const size = contracts(quantity, data.multiplier);
      return (
        await api.submitOrder({
          symbol,
          clientOid: randomUUID(),
          type: "limit",
          side,
          price,
          size,
          leverage: 1,
        })
      ).data.orderId;
    }
    case "htx": {
      const api = new HTX({ apiKey, apiSecret }, network);
      const contract_code = symbol;
      if (cancel)
        return (
          (
            await api.cancelLinearSwapIsolatedOrder({
              contract_code,
              order_id: cancel,
            })
          ).data.successes === cancel
        );
      const { data } = await new HTX({}, network).getLinearSwapContractInfo({
        contract_code,
      });
      const volume = contracts(
        quantity,
        data.find((x) => x.contract_code === contract_code)?.contract_size,
      );
      const result = await api.submitLinearSwapIsolatedOrder({
        contract_code,
        volume,
        price,
        direction: side,
        lever_rate: 1,
        offset: "open",
        order_price_type: "limit",
      });
      return result.data.order_id_str;
    }
  }
}
