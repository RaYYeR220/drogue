import { sectorTags } from "@/cmc/normalize";
import { SAMPLE_BAGS } from "@/lib/bag";
import { buildPlan } from "@/engine/plan";
import { indexMarkets, loadSnapshot } from "@/server/snapshot";

export interface HeroHolding {
  sym: string;
  usd: number;
  kind: "DIRECT" | "PROXY" | "NAKED" | "CASH";
  r2: number;
  shortUsd: number;
  route: string[];
}

export interface HeroData {
  bag: HeroHolding[];
  worst: { start: string; end: string; unhedgedUsd: number; hedgedUsd: number } | null;
  asOf: string;
  perpMarkets: number;
  venues: number;
}

/** The landing hero shows a real plan: the sample bag, planned by the engine on the dated snapshot. */
export function heroData(perpMarkets: number, venues: number): HeroData {
  const snap = loadSnapshot();
  const idx = indexMarkets(snap.perps, snap.venues, snap.universe, snap.returns);
  const byId = new Map(snap.universe.map((c) => [c.id, c]));
  const pick = (r: (typeof SAMPLE_BAGS)[number]["rows"][number]) =>
    r.id ? byId.get(r.id) : snap.universe.filter((c) => c.symbol === r.symbol).sort((a, b) => a.rank - b.rank)[0];
  const holdings = SAMPLE_BAGS[0].rows.flatMap((r) => {
    const c = pick(r);
    return c ? [{ id: c.id, symbol: c.symbol, name: c.name, amount: r.amount, priceUsd: c.priceUsd, tags: sectorTags(c.tags), isStable: c.isStable }] : [];
  });
  const plan = buildPlan(holdings, {
    returns: snap.returns,
    marketsByBase: idx.marketsByBase,
    instruments: idx.instruments,
    liquidations: new Map(snap.liquidations.coins.map((l) => [l.id, l])),
  });
  const venueOf = new Map(plan.instruments.map((i) => [i.id, i.legs[0]?.venue ?? ""]));
  const lines: HeroHolding[] = plan.holdings.map((h) => {
    const k = h.route.kind;
    const ratio = h.route.weights.reduce((s, w) => s + w.ratio, 0);
    return {
      sym: h.symbol,
      usd: h.valueUsd,
      kind: k,
      r2: k === "DIRECT" ? 1 : Math.max(0, h.route.validationR2 ?? 0),
      shortUsd: k === "DIRECT" ? h.valueUsd : ratio * h.valueUsd,
      route:
        k === "DIRECT"
          ? [`short · ${venueOf.get(h.id) ?? ""}`]
          : k === "PROXY"
            ? [h.route.weights.length === 1 ? `${h.route.weights[0].ratio.toFixed(2)}×${h.route.weights[0].symbol}` : h.route.weights.map((w) => w.symbol).join("+"), `explains ${Math.round((h.route.validationR2 ?? 0) * 100)}%`]
            : k === "NAKED"
              ? ["nothing", "tracks it"]
              : ["cash"],
    };
  });
  // Biggest holding in the middle, then alternate outwards: a calm, centred silhouette.
  const sorted = [...lines].sort((a, b) => b.usd - a.usd);
  const arranged: HeroHolding[] = [];
  sorted.forEach((h, i) => (i % 2 === 0 ? arranged.push(h) : arranged.unshift(h)));
  return {
    bag: arranged,
    worst: plan.risk.worstWeek,
    asOf: snap.meta.asOf,
    perpMarkets,
    venues,
  };
}
