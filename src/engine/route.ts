import { correlation, nnlsRidge, predict, r2 } from "./linalg";
import type { ReturnStore } from "./returns";
import type { TrustedMarket } from "./venues";

export interface HoldingInput {
  id: number;
  symbol: string;
  name: string;
  amount: number;
  priceUsd: number;
  tags: string[];
  isStable: boolean;
}

/** A liquid perp underlying that can stand in for coins without their own perp. */
export interface Instrument {
  id: number;
  symbol: string;
  oiUsd: number;
  tags: string[];
}

export interface RouteConfig {
  fitDays: number;
  valDays: number;
  minHistory: number;
  maxInstruments: number;
  minR2: number;
  minDirectOiUsd: number;
  /** Share of the position the coin's own trusted perps must be able to take (at 1% of OI) for a DIRECT route. */
  minDirectCoverage: number;
  proxyMinOiUsd: number;
  lambdaPerObs: number;
  /** Minimum gain in validation R² for adding another instrument. */
  minGain: number;
  majors: number[];
}

export const DEFAULT_ROUTE_CONFIG: RouteConfig = {
  fitDays: 120,
  valDays: 30,
  minHistory: 60,
  maxInstruments: 3,
  minR2: 0.15,
  minDirectOiUsd: 250_000,
  minDirectCoverage: 0.5,
  proxyMinOiUsd: 100_000_000,
  lambdaPerObs: 1e-4,
  minGain: 0.01,
  // BTC, ETH, SOL, BNB, XRP, DOGE
  majors: [1, 1027, 5426, 1839, 52, 74],
};

export interface RouteContext {
  returns: ReturnStore;
  marketsByBase: Map<number, TrustedMarket[]>;
  instruments: Instrument[];
  /** Fit only on data up to this date (walk-forward evaluation). */
  until?: string;
  config?: Partial<RouteConfig>;
}

export type RouteKind = "DIRECT" | "PROXY" | "NAKED" | "CASH";

export interface RouteWeight {
  id: number;
  symbol: string;
  /** Short this many USD of the instrument per 1 USD of the holding. */
  ratio: number;
}

export interface Route {
  kind: RouteKind;
  reason: string;
  weights: RouteWeight[];
  /** R² on the last `valDays` of the fit window, held back from the weights (used to pick the basket, so optimistic). */
  validationR2: number | null;
  fitDays: number;
}

const sharesSector = (a: string[], b: string[]) => a.some((t) => b.includes(t));

export function routeHolding(h: HoldingInput, ctx: RouteContext): Route {
  const cfg = { ...DEFAULT_ROUTE_CONFIG, ...ctx.config };
  if (h.isStable) return { kind: "CASH", reason: "stablecoin: nothing to hedge", weights: [], validationR2: null, fitDays: 0 };

  const own = (ctx.marketsByBase.get(h.id) ?? []).filter((m) => m.oiUsd >= cfg.minDirectOiUsd);
  const value = h.amount * h.priceUsd;
  const capacity = own.reduce((s, m) => s + m.capacityUsd, 0);
  // Short the coin's own perp when its trusted markets can take at least half the position.
  if (own.length && capacity >= cfg.minDirectCoverage * value) {
    const oi = own.reduce((s, m) => s + m.oiUsd, 0);
    return {
      kind: "DIRECT",
      reason: `${own.length} trusted perp market${own.length > 1 ? "s" : ""}, $${fmtM(oi)} open interest`,
      weights: [{ id: h.id, symbol: h.symbol, ratio: 1 }],
      validationR2: null,
      fitDays: 0,
    };
  }
  const thin = own.length ? `its own perps can take only $${fmtM(capacity)} of $${fmtM(value)}; ` : "";

  const ownDates = ctx.returns.commonDates([h.id], { days: cfg.fitDays, until: ctx.until });
  if (ownDates.length < cfg.minHistory) {
    return {
      kind: "NAKED",
      reason: `${thin || "no trusted perp; "}only ${ownDates.length} days of price history`,
      weights: [],
      validationR2: null,
      fitDays: ownDates.length,
    };
  }

  // Candidate instruments: majors, the most co-moving liquid perps, and sector leaders.
  const liquid = ctx.instruments.filter((i) => i.id !== h.id && i.oiUsd >= cfg.proxyMinOiUsd && ctx.returns.count(i.id) >= cfg.minHistory);
  const withCorr = liquid
    .map((i) => {
      const d = ctx.returns.commonDates([h.id, i.id], { days: cfg.fitDays, until: ctx.until });
      return { i, c: d.length >= cfg.minHistory ? correlation(ctx.returns.vector(h.id, d), ctx.returns.vector(i.id, d)) : -1 };
    })
    .filter((x) => x.c > 0);
  const pool = new Map<number, Instrument>();
  for (const x of withCorr) if (cfg.majors.includes(x.i.id)) pool.set(x.i.id, x.i);
  for (const x of [...withCorr].sort((a, b) => b.c - a.c).slice(0, 4)) pool.set(x.i.id, x.i);
  for (const x of withCorr.filter((x) => sharesSector(x.i.tags, h.tags)).sort((a, b) => b.i.oiUsd - a.i.oiUsd).slice(0, 2)) pool.set(x.i.id, x.i);

  const candidates = [...pool.values()];
  const dates = ctx.returns.commonDates([h.id, ...candidates.map((c) => c.id)], { days: cfg.fitDays, until: ctx.until });
  if (candidates.length === 0 || dates.length < cfg.minHistory) {
    return { kind: "NAKED", reason: `${thin}nothing liquid moves with it`, weights: [], validationR2: null, fitDays: dates.length };
  }

  const y = ctx.returns.vector(h.id, dates);
  const cols = new Map(candidates.map((c) => [c.id, ctx.returns.vector(c.id, dates)]));
  const split = dates.length - Math.min(cfg.valDays, Math.floor(dates.length / 3));
  const design = (ids: number[], from: number, to: number) =>
    Array.from({ length: to - from }, (_, t) => ids.map((id) => cols.get(id)![from + t]));

  const chosen: number[] = [];
  let bestR2 = -Infinity;
  while (chosen.length < cfg.maxInstruments) {
    // Score every remaining candidate, then add the best one only if it clears the gain bar.
    let pick: number | null = null;
    let pickR2 = -Infinity;
    for (const c of candidates) {
      if (chosen.includes(c.id)) continue;
      const ids = [...chosen, c.id];
      const Xtr = design(ids, 0, split);
      const w = nnlsRidge(Xtr, y.slice(0, split), cfg.lambdaPerObs * split);
      const score = r2(y.slice(split), predict(design(ids, split, dates.length), w));
      if (score > pickR2) {
        pickR2 = score;
        pick = c.id;
      }
    }
    if (pick === null || !(pickR2 > bestR2 + (chosen.length ? cfg.minGain : 0))) break;
    chosen.push(pick);
    bestR2 = pickR2;
  }

  if (!chosen.length || bestR2 < cfg.minR2) {
    const pct = Math.max(0, Math.round((Number.isFinite(bestR2) ? bestR2 : 0) * 100));
    return {
      kind: "NAKED",
      reason: `${thin}the best liquid proxy explains ${pct}% of its daily moves on held-back days`,
      weights: [],
      validationR2: Number.isFinite(bestR2) ? bestR2 : null,
      fitDays: dates.length,
    };
  }

  const wFull = nnlsRidge(design(chosen, 0, dates.length), y, cfg.lambdaPerObs * dates.length);
  const bySymbol = new Map(candidates.map((c) => [c.id, c.symbol]));
  const weights = chosen
    .map((id, k) => ({ id, symbol: bySymbol.get(id)!, ratio: wFull[k] }))
    .filter((w) => w.ratio > 1e-4);
  return {
    kind: "PROXY",
    reason: `${thin || "no trusted perp; "}${weights.map((w) => `${w.ratio.toFixed(2)}×${w.symbol}`).join(" + ")} explains ${Math.round(bestR2 * 100)}% of its daily moves on held-back days`,
    weights,
    validationR2: bestR2,
    fitDays: dates.length,
  };
}

function fmtM(x: number): string {
  if (x >= 1e9) return `${(x / 1e9).toFixed(1)}B`;
  if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  return `${Math.round(x / 1e3)}k`;
}
