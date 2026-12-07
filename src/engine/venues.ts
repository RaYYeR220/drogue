import type { PerpMarket, Venue } from "@/domain/types";

/**
 * Funding settlement interval, in hours, for venues whose default we know.
 * CoinMarketCap returns `funding_rate` as each venue reports it and has no interval
 * field, so a 1-hour rate on Hyperliquid and an 8-hour rate on Binance look alike.
 * Unknown venues fall back to 8 h and are flagged `intervalAssumed`.
 */
export const FUNDING_INTERVAL_H: Record<string, number> = {
  binance: 8,
  okx: 8,
  bybit: 8,
  gate: 8,
  bitget: 8,
  mexc: 8,
  kucoin: 8,
  bingx: 8,
  htx: 8,
  hyperliquid: 1,
};

// Linear, stablecoin-margined contracts only. "USD" pairs are mostly inverse (coin-margined) and are left out.
const STABLE_QUOTES = new Set(["USDT", "USDC", "FDUSD", "USDE", "USD1", "RLUSD"]);

export interface TrustPolicy {
  /** Only venues CoinMarketCap ranks at or above this (1 = best). */
  maxVenueRank: number;
  /** Reject markets whose reported OI exceeds this multiple of 24h volume. */
  maxOiToVolume: number;
  /** Largest share of one market's open interest a single hedge leg may take. */
  capacityShare: number;
  /** Ignore markets below this open interest (USD). */
  minOiUsd: number;
  /** Restrict to venues the user trades on (slugs). Empty = all trusted. */
  venueSlugs?: string[];
}

export const DEFAULT_POLICY: TrustPolicy = {
  maxVenueRank: 15,
  maxOiToVolume: 25,
  capacityShare: 0.01,
  minOiUsd: 250_000,
};

/** Taker fee assumed when CoinMarketCap reports 0 for a venue (it does for Hyperliquid and several others). */
export const DEFAULT_TAKER_FEE = 0.0005;

export interface TrustedMarket extends PerpMarket {
  venueRank: number;
  makerFee: number;
  takerFee: number;
  feeAssumed: boolean;
  intervalH: number;
  intervalAssumed: boolean;
  /** Funding normalised to an 8-hour period. */
  fundingPer8h: number | null;
  /** Funding a short receives over 7 days per 1 USD of notional (negative = the short pays). */
  carry7dPerUsd: number;
  capacityUsd: number;
}

export type TrustVerdict = { trusted: true } | { trusted: false; reason: string };

export function trustMarket(m: PerpMarket, venue: Venue | undefined, policy: TrustPolicy = DEFAULT_POLICY): TrustVerdict {
  if (!venue) return { trusted: false, reason: "venue not ranked by CoinMarketCap" };
  if (venue.rank > policy.maxVenueRank) return { trusted: false, reason: `venue rank ${venue.rank} > ${policy.maxVenueRank}` };
  if (policy.venueSlugs?.length && !policy.venueSlugs.includes(venue.slug)) return { trusted: false, reason: "venue not selected" };
  if (m.exclusions.length) return { trusted: false, reason: `CoinMarketCap excludes it from ${m.exclusions.join(" and ")}` };
  if (m.outlier) return { trusted: false, reason: "flagged as an outlier by CoinMarketCap" };
  if (!STABLE_QUOTES.has(m.quoteSymbol.toUpperCase())) return { trusted: false, reason: `quoted in ${m.quoteSymbol}` };
  if (m.oiUsd < policy.minOiUsd) return { trusted: false, reason: "open interest too small" };
  if (m.vol24hUsd <= 0 || m.oiUsd / m.vol24hUsd > policy.maxOiToVolume) return { trusted: false, reason: "open interest out of line with volume" };
  if (m.price <= 0) return { trusted: false, reason: "no price" };
  return { trusted: true };
}

export function enrichMarket(m: PerpMarket, venue: Venue, policy: TrustPolicy = DEFAULT_POLICY): TrustedMarket {
  const known = FUNDING_INTERVAL_H[venue.slug];
  const intervalH = known ?? 8;
  const fundingPer8h = m.fundingRate === null ? null : m.fundingRate * (8 / intervalH);
  return {
    ...m,
    venueRank: venue.rank,
    makerFee: venue.makerFee,
    takerFee: venue.takerFee > 0 ? venue.takerFee : DEFAULT_TAKER_FEE,
    feeAssumed: !(venue.takerFee > 0),
    intervalH,
    intervalAssumed: known === undefined,
    fundingPer8h,
    carry7dPerUsd: m.fundingRate === null ? 0 : m.fundingRate * (168 / intervalH),
    capacityUsd: m.oiUsd * policy.capacityShare,
  };
}

export function trustedMarkets(markets: PerpMarket[], venues: Map<number, Venue>, policy: TrustPolicy = DEFAULT_POLICY): TrustedMarket[] {
  const out: TrustedMarket[] = [];
  for (const m of markets) {
    const v = venues.get(m.venueId);
    if (trustMarket(m, v, policy).trusted) out.push(enrichMarket(m, v!, policy));
  }
  return out;
}

export interface Leg {
  marketId: number;
  baseId: number;
  baseSymbol: string;
  venue: string;
  venueSlug: string;
  pair: string;
  notionalUsd: number;
  price: number;
  /** Base units to short. */
  qty: number;
  fundingRate: number | null;
  fundingPer8h: number | null;
  intervalH: number;
  intervalAssumed: boolean;
  /** Funding received by the short over the horizon (negative = paid). */
  carryUsd: number;
  /** Taker fee to open and close. */
  feesUsd: number;
  feeAssumed: boolean;
  oiUsd: number;
  shareOfOi: number;
}

/**
 * Split a short of `notionalUsd` across the best trusted markets for one asset.
 * Score per $1 = funding received over the horizon − round-trip taker fee.
 */
export function pickVenues(
  markets: TrustedMarket[],
  notionalUsd: number,
  horizonDays = 7,
): { legs: Leg[]; uncoveredUsd: number } {
  const scored = markets
    // Unknown settlement interval: never chase its positive carry, only count it if it costs.
    .map((m) => ({ m, score: (m.intervalAssumed ? Math.min(0, m.carry7dPerUsd) : m.carry7dPerUsd) * (horizonDays / 7) - 2 * m.takerFee }))
    .sort((a, b) => b.score - a.score || b.m.oiUsd - a.m.oiUsd);
  const legs: Leg[] = [];
  let left = notionalUsd;
  for (const { m } of scored) {
    if (left <= 0.01) break;
    const take = Math.min(left, m.capacityUsd);
    if (take <= 0) continue;
    legs.push({
      marketId: m.marketId,
      baseId: m.baseId,
      baseSymbol: m.baseSymbol,
      venue: m.venue,
      venueSlug: m.venueSlug,
      pair: m.pair,
      notionalUsd: take,
      price: m.price,
      qty: take / m.price,
      fundingRate: m.fundingRate,
      fundingPer8h: m.fundingPer8h,
      intervalH: m.intervalH,
      intervalAssumed: m.intervalAssumed,
      // An unconfirmed interval may overstate income by up to 8x: count it only when it costs.
      carryUsd: take * (m.intervalAssumed ? Math.min(0, m.carry7dPerUsd) : m.carry7dPerUsd) * (horizonDays / 7),
      feesUsd: take * 2 * m.takerFee,
      feeAssumed: m.feeAssumed,
      oiUsd: m.oiUsd,
      shareOfOi: take / m.oiUsd,
    });
    left -= take;
  }
  return { legs, uncoveredUsd: Math.max(0, left) };
}

/** Sum of trusted open interest per base asset. */
export function oiByBase(markets: TrustedMarket[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const m of markets) out.set(m.baseId, (out.get(m.baseId) ?? 0) + m.oiUsd);
  return out;
}

/** Open-interest-weighted funding per 8 h for one base asset. */
export function weightedFundingPer8h(markets: TrustedMarket[]): number | null {
  let w = 0;
  let s = 0;
  for (const m of markets) {
    if (m.fundingPer8h === null) continue;
    w += m.oiUsd;
    s += m.oiUsd * m.fundingPer8h;
  }
  return w > 0 ? s / w : null;
}
