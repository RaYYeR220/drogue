import { describe, expect, it } from "vitest";
import { nnlsRidge, r2, predict } from "@/engine/linalg";
import { ReturnStore, logReturns } from "@/engine/returns";
import { DEFAULT_POLICY, enrichMarket, pickVenues, trustMarket, trustedMarkets } from "@/engine/venues";
import { routeHolding, type HoldingInput, type Instrument } from "@/engine/route";
import { squeezeRead } from "@/engine/squeeze";
import { buildPlan } from "@/engine/plan";
import { market, noise, seriesFromReturns, venue } from "./helpers";

describe("nnlsRidge", () => {
  it("recovers non-negative weights from a noisy linear mix", () => {
    const n = 400;
    const x1 = noise(n, 0.03, 1);
    const x2 = noise(n, 0.03, 2);
    const e = noise(n, 0.005, 3);
    const y = x1.map((v, i) => 0.6 * v + 0.3 * x2[i] + e[i]);
    const X = x1.map((v, i) => [v, x2[i]]);
    const w = nnlsRidge(X, y, 1e-6);
    expect(w[0]).toBeCloseTo(0.6, 1);
    expect(w[1]).toBeCloseTo(0.3, 1);
    expect(r2(y, predict(X, w))).toBeGreaterThan(0.9);
  });

  it("never shorts a negative relationship (weight clamps to 0)", () => {
    const x = noise(300, 0.02, 4);
    const y = x.map((v, i) => -0.8 * v + noise(300, 0.002, 5)[i]);
    expect(nnlsRidge(x.map((v) => [v]), y, 1e-6)[0]).toBe(0);
  });
});

describe("logReturns", () => {
  it("does not bridge a missing day", () => {
    const r = logReturns({ id: 1, t: ["2026-01-01", "2026-01-02", "2026-01-04"], close: [100, 110, 121] });
    expect([...r.keys()]).toEqual(["2026-01-02"]);
    expect(r.get("2026-01-02")).toBeCloseTo(Math.log(1.1), 12);
  });
});

describe("trust filter and funding", () => {
  const v = new Map([
    [270, venue()],
    [8112, venue({ id: 8112, name: "Hyperliquid", slug: "hyperliquid", rank: 8, makerFee: 0, takerFee: 0.00045 })],
    [999, venue({ id: 999, name: "Tiny", slug: "tiny", rank: 40 })],
    [998, venue({ id: 998, name: "Unknownfund", slug: "unknownfund", rank: 12 })],
  ]);

  it("drops markets CMC excludes, outliers, low-rank venues and absurd OI/volume", () => {
    expect(trustMarket(market({ exclusions: ["price", "volume"] }), v.get(270)).trusted).toBe(false);
    expect(trustMarket(market({ outlier: true }), v.get(270)).trusted).toBe(false);
    expect(trustMarket(market({ venueId: 999 }), v.get(999)).trusted).toBe(false);
    expect(trustMarket(market({ oiUsd: 3e9, vol24hUsd: 175_000 }), v.get(270)).trusted).toBe(false);
    expect(trustMarket(market(), v.get(270)).trusted).toBe(true);
  });

  it("normalises hourly Hyperliquid funding and 8-hour Binance funding to a week", () => {
    const hl = enrichMarket(market({ venueId: 8112, venueSlug: "hyperliquid", fundingRate: 1e-5 }), v.get(8112)!);
    const bn = enrichMarket(market({ fundingRate: 1e-4 }), v.get(270)!);
    expect(hl.carry7dPerUsd).toBeCloseTo(168e-5, 12);
    expect(hl.fundingPer8h).toBeCloseTo(8e-5, 12);
    expect(bn.carry7dPerUsd).toBeCloseTo(21e-4, 12);
    expect(hl.intervalAssumed).toBe(false);
  });

  it("flags an unknown funding interval instead of hiding it", () => {
    const m = enrichMarket(market({ venueId: 998, venueSlug: "unknownfund" }), v.get(998)!);
    expect(m.intervalAssumed).toBe(true);
    expect(m.intervalH).toBe(8);
  });

  it("splits a short across venues at 1% of open interest and reports the rest", () => {
    const ms = trustedMarkets(
      [market({ marketId: 1, oiUsd: 300e6, fundingRate: 2e-4 }), market({ marketId: 2, venueId: 8112, venue: "Hyperliquid", venueSlug: "hyperliquid", oiUsd: 200e6, fundingRate: 1e-5 })],
      v,
      DEFAULT_POLICY,
    );
    const { legs, uncoveredUsd } = pickVenues(ms, 6_000_000);
    expect(legs[0].marketId).toBe(1);
    expect(legs[0].notionalUsd).toBeCloseTo(3_000_000, 0);
    expect(legs[1].notionalUsd).toBeCloseTo(2_000_000, 0);
    expect(uncoveredUsd).toBeCloseTo(1_000_000, 0);
    expect(legs[0].carryUsd).toBeCloseTo(3_000_000 * 2e-4 * 21, 0);
  });
});

function bagWorld() {
  const n = 200;
  const btc = noise(n, 0.03, 10);
  const eth = btc.map((x, i) => 0.8 * x + noise(n, 0.02, 11)[i]);
  const alt = eth.map((x, i) => 0.8 * x + noise(n, 0.01, 12)[i]); // no perp: should proxy on ETH
  const lonely = noise(n, 0.05, 13); // moves with nothing
  const series = [seriesFromReturns(1, btc), seriesFromReturns(1027, eth), seriesFromReturns(500, alt), seriesFromReturns(600, lonely), seriesFromReturns(700, noise(40, 0.05, 14), "2026-06-01")];
  const returns = new ReturnStore(series);
  const v = new Map([[270, venue()]]);
  const ms = trustedMarkets(
    [market({ marketId: 1, baseId: 1, baseSymbol: "BTC", price: 50000 }), market({ marketId: 2, baseId: 1027, baseSymbol: "ETH", pair: "ETH/USDT", price: 3000, fundingRate: -0.0005 })],
    v,
  );
  const marketsByBase = new Map<number, typeof ms>();
  for (const m of ms) marketsByBase.set(m.baseId, [...(marketsByBase.get(m.baseId) ?? []), m]);
  const instruments: Instrument[] = [
    { id: 1, symbol: "BTC", oiUsd: 300e6, tags: ["layer-1"] },
    { id: 1027, symbol: "ETH", oiUsd: 300e6, tags: ["layer-1", "smart-contracts"] },
  ];
  return { returns, marketsByBase, instruments };
}

const holding = (over: Partial<HoldingInput>): HoldingInput => ({ id: 1, symbol: "BTC", name: "Bitcoin", amount: 1, priceUsd: 100, tags: [], isStable: false, ...over });

describe("routeHolding", () => {
  const ctx = bagWorld();

  it("routes a coin with its own trusted perp DIRECT", () => {
    expect(routeHolding(holding({ id: 1 }), ctx).kind).toBe("DIRECT");
  });

  it("proxies a perp-less coin mostly on the asset it tracks", () => {
    const r = routeHolding(holding({ id: 500, symbol: "ALT" }), ctx);
    expect(r.kind).toBe("PROXY");
    const eth = r.weights.find((w) => w.id === 1027)!;
    expect(eth.ratio).toBeGreaterThan(0.6);
    expect(eth.ratio).toBeLessThan(1.0);
    expect(r.validationR2!).toBeGreaterThan(0.5);
  });

  it("leaves a coin that moves with nothing NAKED and says why", () => {
    const r = routeHolding(holding({ id: 600, symbol: "LONE" }), ctx);
    expect(r.kind).toBe("NAKED");
    expect(r.reason).toMatch(/explains|nothing liquid moves with it/);
  });

  it("refuses to fit a coin with too little history", () => {
    const r = routeHolding(holding({ id: 700, symbol: "NEW" }), ctx);
    expect(r.kind).toBe("NAKED");
    expect(r.reason).toMatch(/days of price history/);
  });

  it("treats a stablecoin as cash", () => {
    expect(routeHolding(holding({ id: 825, symbol: "USDT", isStable: true }), ctx).kind).toBe("CASH");
  });
});

describe("squeezeRead", () => {
  const ms = trustedMarkets([market({ fundingRate: -0.0006 })], new Map([[270, venue()]]));
  it("calls it hot when shorts pay heavily", () => {
    expect(squeezeRead(undefined, ms).level).toBe("hot");
  });
  it("calls it hot when shorts are being liquidated", () => {
    const calm = trustedMarkets([market({ fundingRate: 0.0001 })], new Map([[270, venue()]]));
    const liq = { id: 1, symbol: "BTC", long1h: 0, short1h: 0, long4h: 0, short4h: 0, long24h: 1e6, short24h: 5e6, total24h: 6e6, updatedAt: "" };
    expect(squeezeRead(liq, calm).level).toBe("hot");
    expect(squeezeRead(liq ? { ...liq, long24h: 5e6, short24h: 1e6 } : undefined, calm).level).toBe("calm");
    // No liquidation row is reported as unknown, never as calm.
    expect(squeezeRead(undefined, calm).level).toBe("unknown");
  });
});

describe("buildPlan", () => {
  const ctx = { ...bagWorld(), liquidations: new Map() };
  const bag: HoldingInput[] = [
    holding({ id: 1, symbol: "BTC", amount: 1, priceUsd: 50000 }),
    holding({ id: 500, symbol: "ALT", amount: 1000, priceUsd: 30 }),
    holding({ id: 600, symbol: "LONE", amount: 100, priceUsd: 50 }),
    holding({ id: 825, symbol: "USDT", amount: 5000, priceUsd: 1, isStable: true }),
  ];

  it("nets shorts per instrument and accounts for every dollar", () => {
    const plan = buildPlan(bag, ctx);
    expect(plan.valueUsd).toBeCloseTo(50000 + 30000 + 5000 + 5000, 6);
    expect(plan.nakedValueUsd).toBeCloseTo(5000, 6);
    expect(plan.cashValueUsd).toBeCloseTo(5000, 6);
    const btc = plan.instruments.find((i) => i.id === 1)!;
    expect(btc.notionalUsd).toBeGreaterThanOrEqual(50000);
    const eth = plan.instruments.find((i) => i.id === 1027)!;
    expect(eth.squeeze.level).toBe("hot"); // funding −0.05 % / 8 h
  });

  it("removes most daily variance and softens the worst week", () => {
    const plan = buildPlan(bag, ctx);
    expect(plan.risk.varianceRemoved).toBeGreaterThan(0.6);
    expect(plan.risk.worstWeek).not.toBeNull();
    expect(plan.risk.worstWeek!.hedgedUsd).toBeGreaterThan(plan.risk.worstWeek!.unhedgedUsd);
  });
});

describe("review fixes", () => {
  it("never books positive carry from a venue whose funding interval is assumed", () => {
    const v = new Map([[998, venue({ id: 998, slug: "unknownfund", rank: 12 })]]);
    const ms = trustedMarkets([market({ venueId: 998, venueSlug: "unknownfund", fundingRate: 0.001 })], v);
    const { legs } = pickVenues(ms, 1000);
    expect(legs[0].intervalAssumed).toBe(true);
    expect(legs[0].carryUsd).toBe(0);
  });

  it("only counts seven consecutive calendar days as a worst week", async () => {
    const { riskRead } = await import("@/engine/plan");
    const { ReturnStore } = await import("@/engine/returns");
    // Prices with a 3-day hole: the window across the hole must be skipped.
    // Four days, a three-day hole, then forty consecutive days.
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
    const t = [0, 1, 2, 3, ...Array.from({ length: 40 }, (_, i) => 7 + i)].map(day);
    const close = t.map((_, i) => (i === 4 ? 60 : 100 * (1 + 0.01 * Math.sin(i))));
    const store = new ReturnStore([{ id: 1, t, close }]);
    const lines = [{ id: 1, symbol: "X", name: "X", amount: 1, priceUsd: 100, valueUsd: 100, route: { kind: "NAKED" as const, reason: "", weights: [], validationR2: null, fitDays: 0 } }];
    const r = riskRead(lines, [], store, 365);
    const span = (Date.parse(r.worstWeek!.end) - Date.parse(r.worstWeek!.start)) / 86_400_000;
    expect(span).toBe(6);
  });
});
