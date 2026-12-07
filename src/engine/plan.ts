import type { LiqRow } from "@/domain/types";
import { variance } from "./linalg";
import type { ReturnStore } from "./returns";
import { routeHolding, type HoldingInput, type Instrument, type Route, type RouteConfig } from "./route";
import { squeezeRead, type SqueezeRead } from "./squeeze";
import { pickVenues, weightedFundingPer8h, type Leg, type TrustedMarket } from "./venues";

export interface PlanContext {
  returns: ReturnStore;
  marketsByBase: Map<number, TrustedMarket[]>;
  instruments: Instrument[];
  liquidations: Map<number, LiqRow>;
  until?: string;
  routeConfig?: Partial<RouteConfig>;
}

export interface HoldingLine {
  id: number;
  symbol: string;
  name: string;
  amount: number;
  priceUsd: number;
  valueUsd: number;
  route: Route;
}

export interface InstrumentLine {
  id: number;
  symbol: string;
  /** Total short wanted on this instrument (netted across holdings). */
  notionalUsd: number;
  /** Which holdings asked for it, in USD. */
  from: Array<{ id: number; symbol: string; usd: number }>;
  legs: Leg[];
  filledUsd: number;
  uncoveredUsd: number;
  carryUsd: number;
  feesUsd: number;
  fundingPer8h: number | null;
  squeeze: SqueezeRead;
}

export interface WorstWeek {
  start: string;
  end: string;
  unhedgedUsd: number;
  hedgedUsd: number;
}

export interface RiskRead {
  days: number;
  dailyVolUnhedged: number;
  dailyVolHedged: number;
  /** 1 − Var(hedged)/Var(unhedged) over `days`, with today's hedge ratios. */
  varianceRemoved: number;
  worstWeek: WorstWeek | null;
  /** Holdings left out of the risk read for lack of history. */
  excluded: string[];
}

export interface HedgePlan {
  horizonDays: number;
  valueUsd: number;
  hedgedNotionalUsd: number;
  filledUsd: number;
  carryUsd: number;
  feesUsd: number;
  /** Fees minus funding received over the horizon (negative = the hedge pays you). */
  netCostUsd: number;
  uncoveredUsd: number;
  nakedValueUsd: number;
  cashValueUsd: number;
  holdings: HoldingLine[];
  instruments: InstrumentLine[];
  risk: RiskRead;
  warnings: string[];
}

export function buildPlan(holdings: HoldingInput[], ctx: PlanContext, horizonDays = 7, riskDays = 365): HedgePlan {
  const lines: HoldingLine[] = holdings.map((h) => ({
    id: h.id,
    symbol: h.symbol,
    name: h.name,
    amount: h.amount,
    priceUsd: h.priceUsd,
    valueUsd: h.amount * h.priceUsd,
    route: routeHolding(h, { returns: ctx.returns, marketsByBase: ctx.marketsByBase, instruments: ctx.instruments, until: ctx.until, config: ctx.routeConfig }),
  }));

  const wanted = new Map<number, InstrumentLine["from"]>();
  const symbolOf = new Map<number, string>();
  for (const l of lines) {
    for (const w of l.route.weights) {
      const usd = w.ratio * l.valueUsd;
      if (usd <= 0) continue;
      symbolOf.set(w.id, w.symbol);
      const arr = wanted.get(w.id) ?? [];
      arr.push({ id: l.id, symbol: l.symbol, usd });
      wanted.set(w.id, arr);
    }
  }

  const instruments: InstrumentLine[] = [...wanted.entries()]
    .map(([id, from]) => {
      const notionalUsd = from.reduce((s, f) => s + f.usd, 0);
      const markets = ctx.marketsByBase.get(id) ?? [];
      const { legs, uncoveredUsd } = pickVenues(markets, notionalUsd, horizonDays);
      const filledUsd = legs.reduce((s, x) => s + x.notionalUsd, 0);
      return {
        id,
        symbol: symbolOf.get(id)!,
        notionalUsd,
        from,
        legs,
        filledUsd,
        uncoveredUsd,
        carryUsd: legs.reduce((s, x) => s + x.carryUsd, 0),
        feesUsd: legs.reduce((s, x) => s + x.feesUsd, 0),
        fundingPer8h: weightedFundingPer8h(markets),
        squeeze: squeezeRead(ctx.liquidations.get(id), markets),
      };
    })
    .sort((a, b) => b.notionalUsd - a.notionalUsd);

  const valueUsd = lines.reduce((s, l) => s + l.valueUsd, 0);
  const sum = (f: (i: InstrumentLine) => number) => instruments.reduce((s, i) => s + f(i), 0);
  const carryUsd = sum((i) => i.carryUsd);
  const feesUsd = sum((i) => i.feesUsd);
  const nakedValueUsd = lines.filter((l) => l.route.kind === "NAKED").reduce((s, l) => s + l.valueUsd, 0);
  const cashValueUsd = lines.filter((l) => l.route.kind === "CASH").reduce((s, l) => s + l.valueUsd, 0);

  const warnings: string[] = [];
  if (instruments.some((i) => i.uncoveredUsd > 0.01)) warnings.push("Part of the hedge exceeds 1% of trusted open interest; the uncovered part is listed per instrument.");
  if (instruments.some((i) => i.legs.some((l) => l.intervalAssumed))) warnings.push("Some venues do not publish a funding interval we know; their carry assumes 8-hour settlement.");
  if (instruments.some((i) => i.squeeze.level === "hot")) warnings.push("At least one hedge instrument shows squeeze risk right now.");

  return {
    horizonDays,
    valueUsd,
    hedgedNotionalUsd: sum((i) => i.notionalUsd),
    filledUsd: sum((i) => i.filledUsd),
    carryUsd,
    feesUsd,
    netCostUsd: feesUsd - carryUsd,
    uncoveredUsd: sum((i) => i.uncoveredUsd),
    nakedValueUsd,
    cashValueUsd,
    holdings: lines,
    instruments,
    risk: riskRead(lines, instruments, ctx.returns, riskDays, ctx.until),
    warnings,
  };
}

/** Daily risk of the bag with and without today's filled hedge, over the last `days` of shared history. */
export function riskRead(lines: HoldingLine[], instruments: InstrumentLine[], returns: ReturnStore, days: number, until?: string): RiskRead {
  const risky = lines.filter((l) => l.route.kind !== "CASH" && l.valueUsd > 0);
  const excluded = risky.filter((l) => returns.count(l.id) < 30).map((l) => l.symbol);
  const included = risky.filter((l) => returns.count(l.id) >= 30);
  const hedges = instruments.filter((i) => i.filledUsd > 0 && returns.count(i.id) >= 30);
  const total = lines.reduce((s, l) => s + l.valueUsd, 0);
  const ids = [...new Set([...included.map((l) => l.id), ...hedges.map((h) => h.id)])];
  const dates = ids.length ? returns.commonDates(ids, { days, until }) : [];
  if (dates.length < 20 || total <= 0) {
    return { days: dates.length, dailyVolUnhedged: 0, dailyVolHedged: 0, varianceRemoved: 0, worstWeek: null, excluded };
  }
  const R = new Map(ids.map((id) => [id, returns.vector(id, dates)]));
  const p = dates.map((_, t) => included.reduce((s, l) => s + (l.valueUsd / total) * R.get(l.id)![t], 0));
  const q = dates.map((_, t) => hedges.reduce((s, h) => s + (h.filledUsd / total) * R.get(h.id)![t], 0));
  const hedged = p.map((x, t) => x - q[t]);
  const vu = variance(p);
  const vh = variance(hedged);

  let worst: WorstWeek | null = null;
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  for (let t = 6; t < dates.length; t++) {
    const from = t - 6;
    // Seven consecutive calendar days only: a gap in the shared history would stretch the week.
    if (day(dates[t]) - day(dates[from]) !== 6) continue;
    const cum = (id: number) => R.get(id)!.slice(from, t + 1).reduce((s, x) => s + x, 0);
    const unhedged = included.reduce((s, l) => s + l.valueUsd * (Math.exp(cum(l.id)) - 1), 0);
    const shortPnl = hedges.reduce((s, h) => s - h.filledUsd * (Math.exp(cum(h.id)) - 1), 0);
    if (!worst || unhedged < worst.unhedgedUsd) {
      worst = { start: dates[from], end: dates[t], unhedgedUsd: unhedged, hedgedUsd: unhedged + shortPnl };
    }
  }

  return {
    days: dates.length,
    dailyVolUnhedged: Math.sqrt(vu),
    dailyVolHedged: Math.sqrt(vh),
    varianceRemoved: vu > 0 ? 1 - vh / vu : 0,
    worstWeek: worst,
    excluded,
  };
}
