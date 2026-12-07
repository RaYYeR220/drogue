import { cmcGet, type CmcOptions } from "./client";
import type { Receipt } from "./receipt";
import {
  normalizeHistorical,
  normalizeLiquidations,
  normalizeListings,
  normalizePerps,
  normalizeVenues,
  type RawPerpList,
} from "./normalize";
import type { Coin, LiqRow, PerpMarket, Series, Venue } from "@/domain/types";

export interface WithReceipts<T> {
  data: T;
  receipts: Receipt[];
}

/** Every CoinMarketCap endpoint Drogue calls, in one place. */
export const ENDPOINTS = {
  listings: "/v3/cryptocurrency/listings/latest",
  quotes: "/v3/cryptocurrency/quotes/latest",
  history: "/v3/cryptocurrency/quotes/historical",
  map: "/v1/cryptocurrency/map",
  perpsByCrypto: "/v5/cryptocurrency/derivatives/market-pairs/list/latest",
  perpsByExchange: "/v5/exchange/derivatives/market-pairs/list/latest",
  derivVenues: "/v5/exchange/derivatives/list",
  liqByCrypto: "/v5/derivatives/liquidations/cryptocurrency/list/latest",
  liqGlobal: "/v5/derivatives/liquidations/quotes/latest",
  keyInfo: "/v1/key/info",
} as const;

export async function getListings(limit = 500, opts: CmcOptions = {}): Promise<WithReceipts<Coin[]>> {
  const { data, receipt } = await cmcGet<Parameters<typeof normalizeListings>[0]>(
    ENDPOINTS.listings,
    { limit, sort: "market_cap" },
    { ttlSec: 300, ...opts },
  );
  return { data: normalizeListings(data), receipts: [receipt] };
}

export async function getQuotes(ids: number[], opts: CmcOptions = {}): Promise<WithReceipts<Coin[]>> {
  if (ids.length === 0) return { data: [], receipts: [] };
  const { data, receipt } = await cmcGet<Parameters<typeof normalizeListings>[0]>(
    ENDPOINTS.quotes,
    { id: [...new Set(ids)].sort((a, b) => a - b).join(",") },
    { ttlSec: 120, ...opts },
  );
  return { data: normalizeListings(Array.isArray(data) ? data : Object.values(data)), receipts: [receipt] };
}

/** Daily closes for up to `days` (≤365 on the Basic plan). Batched 20 ids per call. */
export async function getDailyHistory(ids: number[], days = 365, opts: CmcOptions = {}): Promise<WithReceipts<Series[]>> {
  const out: Series[] = [];
  const receipts: Receipt[] = [];
  const uniq = [...new Set(ids)].sort((a, b) => a - b);
  for (let i = 0; i < uniq.length; i += 20) {
    const chunk = uniq.slice(i, i + 20);
    const { data, receipt } = await cmcGet<Parameters<typeof normalizeHistorical>[0]>(
      ENDPOINTS.history,
      { id: chunk.join(","), interval: "daily", count: Math.min(days, 365) },
      { ttlSec: 86400, ...opts },
    );
    out.push(...normalizeHistorical(data));
    receipts.push(receipt);
  }
  return { data: out, receipts };
}

export async function getPerpsByCrypto(id: number, opts: CmcOptions = {}): Promise<WithReceipts<PerpMarket[]>> {
  const { data, receipt } = await cmcGet<RawPerpList>(
    ENDPOINTS.perpsByCrypto,
    { crypto_id: id, category: "perpetual", limit: 500 },
    { ttlSec: 300, ...opts },
  );
  return { data: normalizePerps(data), receipts: [receipt] };
}

export async function getPerpsByExchange(exchangeId: number, opts: CmcOptions = {}): Promise<WithReceipts<PerpMarket[]>> {
  const out: PerpMarket[] = [];
  const receipts: Receipt[] = [];
  for (let start = 1; start < 5000; start += 1000) {
    const { data, receipt } = await cmcGet<RawPerpList & { num_market_pairs?: number }>(
      ENDPOINTS.perpsByExchange,
      { exchange_id: exchangeId, category: "perpetual", start, limit: 1000 },
      { ttlSec: 900, ...opts },
    );
    out.push(...normalizePerps(data));
    receipts.push(receipt);
    if ((data.market_pairs?.length ?? 0) < 1000) break;
  }
  return { data: out, receipts };
}

export async function getDerivVenues(opts: CmcOptions = {}): Promise<WithReceipts<Venue[]>> {
  const { data, receipt } = await cmcGet<Parameters<typeof normalizeVenues>[0]>(
    ENDPOINTS.derivVenues,
    { limit: 100 },
    { ttlSec: 3600, ...opts },
  );
  return { data: normalizeVenues(data), receipts: [receipt] };
}

/** Rolling liquidations per coin. Pass `ids` for specific coins, or page through the top `limit` (max 250 per call). */
export async function getLiquidations(sel: { ids?: number[]; limit?: number } = {}, opts: CmcOptions = {}): Promise<WithReceipts<LiqRow[]>> {
  type Raw = Parameters<typeof normalizeLiquidations>[0] & { has_more?: boolean };
  const out: LiqRow[] = [];
  const receipts: Receipt[] = [];
  if (sel.ids && sel.ids.length === 0) return { data: [], receipts: [] };
  if (sel.ids?.length) {
    const ids = [...new Set(sel.ids)].sort((a, b) => a - b);
    for (let i = 0; i < ids.length; i += 100) {
      const { data, receipt } = await cmcGet<Raw>(
        ENDPOINTS.liqByCrypto,
        { crypto_id: ids.slice(i, i + 100).join(","), skip_invalid: true, limit: 250 },
        { ttlSec: 600, ...opts },
      );
      out.push(...normalizeLiquidations(data));
      receipts.push(receipt);
    }
    return { data: out, receipts };
  }
  const limit = sel.limit ?? 250;
  for (let start = 1; start <= limit; start += 250) {
    const { data, receipt } = await cmcGet<Raw>(
      ENDPOINTS.liqByCrypto,
      { start, limit: Math.min(250, limit - start + 1) },
      { ttlSec: 600, ...opts },
    );
    out.push(...normalizeLiquidations(data));
    receipts.push(receipt);
    if (!data.has_more) break;
  }
  return { data: out, receipts };
}

export interface GlobalLiq {
  long24h: number;
  short24h: number;
  total24h: number;
  long1h: number;
  short1h: number;
  updatedAt: string;
}

export async function getGlobalLiquidations(opts: CmcOptions = {}): Promise<WithReceipts<GlobalLiq>> {
  const { data, receipt } = await cmcGet<{ quotes: Array<Record<string, number | string>> }>(ENDPOINTS.liqGlobal, {}, { ttlSec: 600, ...opts });
  const q = data.quotes?.[0] ?? {};
  const n = (k: string) => Number(q[k] ?? 0);
  return {
    data: {
      long24h: n("long_liquidations_24h"),
      short24h: n("short_liquidations_24h"),
      total24h: n("total_liquidations_24h"),
      long1h: n("long_liquidations_1h"),
      short1h: n("short_liquidations_1h"),
      updatedAt: String(q.last_updated ?? ""),
    },
    receipts: [receipt],
  };
}

export interface KeyUsage {
  creditsLeft: number;
  creditLimit: number;
  rateLimitMinute: number;
}

export async function getKeyUsage(opts: CmcOptions = {}): Promise<WithReceipts<KeyUsage>> {
  const { data, receipt } = await cmcGet<{
    plan: { credit_limit_monthly: number; rate_limit_minute: number };
    usage: { current_month: { credits_left: number } };
  }>(ENDPOINTS.keyInfo, {}, { ttlSec: 60, ...opts });
  return {
    data: {
      creditsLeft: data.usage.current_month.credits_left,
      creditLimit: data.plan.credit_limit_monthly,
      rateLimitMinute: data.plan.rate_limit_minute,
    },
    receipts: [receipt],
  };
}
