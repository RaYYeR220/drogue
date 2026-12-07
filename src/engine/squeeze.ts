import type { LiqRow } from "@/domain/types";
import { weightedFundingPer8h, type TrustedMarket } from "./venues";

export type SqueezeLevel = "calm" | "watch" | "hot" | "unknown";

export interface SqueezeRead {
  level: SqueezeLevel;
  reasons: string[];
  fundingPer8h: number | null;
  shortLiq24h: number;
  longLiq24h: number;
  /** Shorts' share of the last 24 h of liquidations. */
  shortShare: number | null;
  /** Short liquidations over trusted open interest. */
  shortLiqToOi: number | null;
}

/**
 * How dangerous is it to be short this asset right now? Reads CoinMarketCap's rolling
 * liquidations and the open-interest-weighted funding across trusted perp markets.
 */
export function squeezeRead(liq: LiqRow | undefined, markets: TrustedMarket[]): SqueezeRead {
  const fundingPer8h = weightedFundingPer8h(markets);
  const oi = markets.reduce((s, m) => s + m.oiUsd, 0);
  const shortLiq24h = liq?.short24h ?? 0;
  const longLiq24h = liq?.long24h ?? 0;
  const total = shortLiq24h + longLiq24h;
  const shortShare = total > 0 ? shortLiq24h / total : null;
  const shortLiqToOi = oi > 0 && liq ? shortLiq24h / oi : null;
  const reasons: string[] = [];
  let level: SqueezeLevel = "calm";
  const raise = (l: "watch" | "hot") => {
    if (l === "hot" || level === "calm") level = l;
  };

  if (fundingPer8h !== null && fundingPer8h < -0.0003) {
    raise("hot");
    reasons.push(`shorts pay ${(Math.abs(fundingPer8h) * 100).toFixed(3)}% every 8 h`);
  } else if (fundingPer8h !== null && fundingPer8h < 0) {
    raise("watch");
    reasons.push(`funding across venues leans negative (${(fundingPer8h * 100).toFixed(4)}% / 8 h): shorts pay on most venues`);
  }
  if (shortShare !== null && shortLiqToOi !== null && shortShare > 0.65 && shortLiqToOi > 0.005) {
    raise("hot");
    reasons.push(`${Math.round(shortShare * 100)}% of the last 24 h liquidations hit shorts`);
  } else if (shortShare !== null && shortShare > 0.55) {
    raise("watch");
    reasons.push(`shorts took ${Math.round(shortShare * 100)}% of the last 24 h liquidations`);
  }
  if (level === "calm" && !liq) {
    level = "unknown";
    reasons.push("CoinMarketCap has no liquidation data for it");
  } else if (level === "calm") reasons.push("no sign of a short squeeze");
  return { level, reasons, fundingPer8h, shortLiq24h, longLiq24h, shortShare, shortLiqToOi };
}
