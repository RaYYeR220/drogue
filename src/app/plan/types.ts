import type { Receipt } from "@/cmc/receipt";
import type { HedgePlan } from "@/engine/plan";

/** The JSON `/api/plan` returns (mirrors server/plan-service PlanResponse). */
export interface PlanPayload {
  mode: "live" | "snapshot";
  asOf: string;
  snapshotAsOf: string;
  plan: HedgePlan;
  sources: {
    price: Record<string, string>;
    perps: Record<string, string>;
    history: Record<string, string>;
    venues: string | null;
    liquidations: string | null;
  };
  receipts: Receipt[];
  notes: string[];
  policy: { maxVenueRank: number; capacityShare: number; maxOiToVolume: number; venueSlugs: string[] };
  credits?: { used: number; left: number };
}

export interface VenueOption {
  id: number;
  name: string;
  slug: string;
  rank: number;
  takerFee: number;
  oiUsd: number;
}

export interface CoinHit {
  id: number;
  symbol: string;
  name: string;
  rank: number;
  priceUsd: number;
  isStable: boolean;
}
