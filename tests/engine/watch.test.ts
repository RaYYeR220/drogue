import { describe, expect, it } from "vitest";
import { compareHedge, decodeWatch, encodeWatch, snapshotHedge, type Watched } from "@/lib/watch";
import type { HedgePlan } from "@/engine/plan";

function plan(solUsd: number, solPrice: number, funding: number, nexoKind = "PROXY"): HedgePlan {
  const leg = { marketId: 7, baseId: 5426, baseSymbol: "SOL", venue: "Binance", venueSlug: "binance", pair: "SOL/USDT", notionalUsd: solUsd, price: solPrice, qty: solUsd / solPrice, fundingRate: funding, fundingPer8h: funding, intervalH: 8, intervalAssumed: false, carryUsd: 0, feesUsd: 0, feeAssumed: false, oiUsd: 5e8, shareOfOi: 0 };
  return {
    horizonDays: 7, valueUsd: solUsd, hedgedNotionalUsd: solUsd, filledUsd: solUsd, carryUsd: 0, feesUsd: 0, netCostUsd: 0, uncoveredUsd: 0, nakedValueUsd: 0, cashValueUsd: 0,
    holdings: [
      { id: 5426, symbol: "SOL", name: "Solana", amount: 1, priceUsd: solPrice, valueUsd: solUsd, route: { kind: "DIRECT", reason: "", weights: [], validationR2: null, fitDays: 0 } },
      { id: 1693, symbol: "NEXO", name: "Nexo", amount: 1, priceUsd: 1, valueUsd: 1, route: { kind: nexoKind as "PROXY", reason: "", weights: [], validationR2: null, fitDays: 0 } },
    ],
    instruments: [{ id: 5426, symbol: "SOL", notionalUsd: solUsd, from: [], legs: [leg], filledUsd: solUsd, uncoveredUsd: 0, carryUsd: 0, feesUsd: 0, fundingPer8h: funding, squeeze: { level: "calm", reasons: [], fundingPer8h: funding, shortLiq24h: 0, longLiq24h: 0, shortShare: null, shortLiqToOi: null } }],
    risk: { days: 0, dailyVolUnhedged: 0, dailyVolHedged: 0, varianceRemoved: 0, worstWeek: null, excluded: [] },
    warnings: [],
  };
}

describe("hedge watch", () => {
  it("round-trips through the URL", () => {
    const w = snapshotHedge(plan(10_000, 50, 1e-4), new Date("2026-12-07T00:00:00Z"));
    expect(decodeWatch(encodeWatch(w))).toEqual(w);
    expect(decodeWatch("not-base64!!")).toBeNull();
    // Malformed tuples are dropped, not trusted.
    const bad = encodeWatch({ t: "2026-12-07T00:00:00.000Z", legs: [[1, "<img src=x>", "binance", 1, 1, null], [1, "BTC", "binance", 1, Number.NaN as unknown as number, null], [1, "BTC", "binance", 1, 2, 0.0001]], routes: [[1, "EVIL"], [1, "DIRECT"]] } as Watched);
    expect(decodeWatch(bad)).toEqual({ t: "2026-12-07T00:00:00.000Z", legs: [[1, "BTC", "binance", 1, 2, 0.0001]], routes: [[1, "DIRECT"]] });
  });

  it("asks to add when the coin rallied and the bag grew past the short", () => {
    const w: Watched = snapshotHedge(plan(10_000, 50, 1e-4));
    // SOL up 30%: the bag is worth 13,000, the old short of 200 SOL is now 13,000 too: in range.
    expect(compareHedge(w, plan(13_000, 65, 1e-4)).instruments[0].action).toBe("in range");
    // The user bought more SOL: the bag is 20,000 at the same price, the short still 10,000.
    const d = compareHedge(w, plan(20_000, 50, 1e-4));
    expect(d.instruments[0].action).toMatch(/^add about 200 SOL/);
  });

  it("flags a funding flip and a route change", () => {
    const w = snapshotHedge(plan(10_000, 50, 1e-4, "PROXY"));
    const d = compareHedge(w, plan(10_000, 50, -2e-4, "DIRECT"));
    expect(d.flips).toEqual([{ symbol: "SOL", venue: "binance", then: 1e-4, now: -2e-4 }]);
    expect(d.routeChanges).toEqual([{ symbol: "NEXO", then: "PROXY", now: "DIRECT" }]);
  });
});
