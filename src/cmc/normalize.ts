import type { Coin, LiqRow, PerpMarket, Series, Venue } from "@/domain/types";

/* Raw shapes: only the fields Drogue reads. */

interface RawPerpPair {
  market_id: number;
  market_pair_symbol: string;
  category: string;
  outlier_detected: boolean;
  exclusions?: string[];
  exchange?: { exchange_id: number; exchange_name: string; exchange_slug: string };
  market_pair_base: { crypto_id: number; symbol: string };
  market_pair_quote: { crypto_id: number; symbol: string };
  exchange_reported_quotes?: Array<{
    price?: number;
    open_interest?: number | null;
    index_basis?: number | null;
    funding_rate?: number | null;
    last_updated?: string;
  }>;
  quotes?: Array<{ price?: number; volume_24h?: number | null; open_interest?: number | null; last_updated?: string }>;
}

export interface RawPerpList {
  /** Present on the per-exchange endpoint, where pairs carry no `exchange` object. */
  exchange_id?: number;
  exchange_name?: string;
  exchange_slug?: string;
  market_pairs: RawPerpPair[];
}

interface RawVenue {
  exchange_id: number;
  exchange_name: string;
  exchange_slug: string;
  rank: number | null;
  liquidity_score?: number | null;
  exchange_score?: number | null;
  quotes?: Array<{ open_interest_usd?: number | null; derivative_volume_usd?: number | null; maker_fees?: number | null; taker_fees?: number | null }>;
}

interface RawLiq {
  crypto_id: number;
  symbol: string;
  quotes?: Array<Record<string, number | string>>;
}

interface RawListing {
  id: number;
  name: string;
  symbol: string;
  slug: string;
  cmc_rank: number;
  /** Listings return slugs; quotes/latest returns `{slug, category}` objects. */
  tags?: Array<string | { slug: string; category?: string }>;
  quote?: Array<{ symbol: string; price?: number; market_cap?: number; volume_24h?: number }> | Record<string, { price?: number; market_cap?: number; volume_24h?: number }>;
}

interface RawHistorical {
  id: number;
  quotes: Array<{ timestamp: string; quote: { USD: { price: number } } }>;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function normalizePerps(raw: RawPerpList): PerpMarket[] {
  return (raw.market_pairs ?? [])
    .filter((p) => p.category === "perpetual")
    .map((p) => {
      const er = p.exchange_reported_quotes?.[0] ?? {};
      const q = p.quotes?.[0] ?? {};
      return {
        marketId: p.market_id,
        baseId: p.market_pair_base.crypto_id,
        baseSymbol: p.market_pair_base.symbol,
        venueId: p.exchange?.exchange_id ?? raw.exchange_id ?? 0,
        venue: p.exchange?.exchange_name ?? raw.exchange_name ?? "",
        venueSlug: p.exchange?.exchange_slug ?? raw.exchange_slug ?? "",
        pair: p.market_pair_symbol,
        quoteSymbol: p.market_pair_quote.symbol,
        price: num(q.price ?? er.price),
        oiUsd: num(q.open_interest ?? er.open_interest),
        vol24hUsd: num(q.volume_24h),
        fundingRate: typeof er.funding_rate === "number" ? er.funding_rate : null,
        indexBasis: typeof er.index_basis === "number" ? er.index_basis : null,
        exclusions: p.exclusions ?? [],
        outlier: Boolean(p.outlier_detected),
        updatedAt: q.last_updated ?? er.last_updated ?? "",
      };
    });
}

export function normalizeVenues(raw: { exchanges: RawVenue[] }): Venue[] {
  return (raw.exchanges ?? []).map((e) => {
    const q = e.quotes?.[0] ?? {};
    return {
      id: e.exchange_id,
      name: e.exchange_name,
      slug: e.exchange_slug,
      rank: e.rank ?? 9999,
      // CMC reports fees in percent (0.02 = 0.02 %).
      makerFee: num(q.maker_fees) / 100,
      takerFee: num(q.taker_fees) / 100,
      liquidityScore: num(e.liquidity_score),
      exchangeScore: num(e.exchange_score),
      oiUsd: num(q.open_interest_usd),
      volUsd: num(q.derivative_volume_usd),
    };
  });
}

export function normalizeLiquidations(raw: { cryptocurrencies: RawLiq[] }): LiqRow[] {
  return (raw.cryptocurrencies ?? []).map((c) => {
    const q = c.quotes?.[0] ?? {};
    return {
      id: c.crypto_id,
      symbol: c.symbol,
      long1h: num(q.long_liquidations_1h),
      short1h: num(q.short_liquidations_1h),
      long4h: num(q.long_liquidations_4h),
      short4h: num(q.short_liquidations_4h),
      long24h: num(q.long_liquidations_24h),
      short24h: num(q.short_liquidations_24h),
      total24h: num(q.total_liquidations_24h),
      updatedAt: String(q.last_updated ?? ""),
    };
  });
}

const STABLE_TAGS = new Set(["stablecoin", "usd-stablecoin", "fiat-stablecoin", "algorithmic-stablecoin", "asset-backed-stablecoin"]);

export function normalizeListings(raw: RawListing[]): Coin[] {
  return raw.map((c) => {
    const quote = Array.isArray(c.quote) ? c.quote.find((q) => q.symbol === "USD") ?? c.quote[0] : c.quote?.USD;
    const tags = (c.tags ?? []).map((t) => (typeof t === "string" ? t : t.slug));
    return {
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      slug: c.slug,
      rank: c.cmc_rank,
      priceUsd: num(quote?.price),
      mcapUsd: num(quote?.market_cap),
      vol24hUsd: num(quote?.volume_24h),
      tags,
      isStable: tags.some((t) => STABLE_TAGS.has(t)),
    };
  });
}

/** `/v3/cryptocurrency/quotes/historical` → one Series per id (daily closes, oldest first). */
export function normalizeHistorical(raw: Record<string, RawHistorical | RawHistorical[]>): Series[] {
  return Object.values(raw).map((entry) => {
    const e = Array.isArray(entry) ? entry[0] : entry;
    const rows = [...(e.quotes ?? [])]
      .filter((q) => Number.isFinite(q.quote?.USD?.price) && q.quote.USD.price > 0)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return { id: e.id, t: rows.map((r) => r.timestamp.slice(0, 10)), close: rows.map((r) => r.quote.USD.price) };
  });
}

const NOISE_TAG = /portfolio|listing|launchpad|launchpool|estate|awards|^sec-|alleged|made-in|strategic|taxonomy|reserve|alt-season|^binance-ecosystem$|^ethereum-ecosystem$|^mineable$|^pow$|^pos$|^sha-256$|^platform$|^dpos$|^scrypt$|^medium-of-exchange$/;

/** Tags that describe what a coin is (sector, chain), without fund portfolios, listings and other labels. */
export function sectorTags(tags: string[]): string[] {
  return tags.filter((t) => !NOISE_TAG.test(t));
}
