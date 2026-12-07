import type { PerpMarket, Series, Venue } from "@/domain/types";
import { gaussian, rng } from "@/engine/linalg";

export function dates(n: number, start = "2026-01-01"): string[] {
  const out: string[] = [];
  const t = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(t.toISOString().slice(0, 10));
    t.setUTCDate(t.getUTCDate() + 1);
  }
  return out;
}

/** Build a price series from log returns (first close = 100). */
export function seriesFromReturns(id: number, r: number[], start = "2026-01-01"): Series {
  const t = dates(r.length + 1, start);
  const close = [100];
  for (const x of r) close.push(close[close.length - 1] * Math.exp(x));
  return { id, t, close };
}

export function noise(n: number, sd: number, seed: number): number[] {
  const rand = rng(seed);
  return Array.from({ length: n }, () => gaussian(rand) * sd);
}

export function venue(over: Partial<Venue> = {}): Venue {
  return { id: 270, name: "Binance", slug: "binance", rank: 1, makerFee: 0.0002, takerFee: 0.0004, liquidityScore: 900, exchangeScore: 10, oiUsd: 1e10, volUsd: 5e10, ...over };
}

export function market(over: Partial<PerpMarket> = {}): PerpMarket {
  return {
    marketId: 1,
    baseId: 1,
    baseSymbol: "BTC",
    venueId: 270,
    venue: "Binance",
    venueSlug: "binance",
    pair: "BTC/USDT",
    quoteSymbol: "USDT",
    price: 50000,
    oiUsd: 300_000_000,
    vol24hUsd: 1_000_000_000,
    fundingRate: 0.0001,
    indexBasis: 0.0001,
    exclusions: [],
    outlier: false,
    updatedAt: "2026-12-07T00:00:00Z",
    ...over,
  };
}
