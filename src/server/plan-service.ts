import { z } from "zod";
import {
  getDerivVenues,
  getKeyUsage,
  getLiquidations,
  getPerpsByCrypto,
  getQuotes,
  type WithReceipts,
} from "@/cmc/endpoints";
import { CmcError } from "@/cmc/client";
import { sectorTags } from "@/cmc/normalize";
import { chargedCredits, dedupeReceipts, type Receipt } from "@/cmc/receipt";
import type { Coin, LiqRow, PerpMarket, Venue } from "@/domain/types";
import { buildPlan, type HedgePlan } from "@/engine/plan";
import type { HoldingInput } from "@/engine/route";
import { DEFAULT_POLICY, type TrustPolicy } from "@/engine/venues";
import { CREDIT_RESERVE, LIMITS, liveBudgetDenied, settleCredits, worstCaseCredits } from "./limits";
import { indexMarkets, loadSnapshot, type Snapshot } from "./snapshot";

export const PlanRequestSchema = z.object({
  holdings: z
    .array(
      z
        .object({
          id: z.number().int().positive().optional(),
          symbol: z.string().trim().min(1).max(20).optional(),
          amount: z.number().finite().positive().max(1e15),
        })
        .refine((h) => h.id !== undefined || h.symbol !== undefined, "each holding needs an id or a symbol"),
    )
    .min(1, "add at least one holding")
    .max(25, "at most 25 holdings"),
  /** Venue slugs the user trades on. Empty or missing = all trusted venues. */
  venues: z.array(z.string().trim().min(1)).max(20).optional(),
  horizonDays: z.number().int().min(1).max(30).optional(),
  /** Force the dated snapshot (no live calls). */
  snapshot: z.boolean().optional(),
});
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

export class PlanInputError extends Error {}

/** Which receipt backs which number. */
export interface Sources {
  price: Record<number, string>;
  perps: Record<number, string>;
  history: Record<number, string>;
  venues: string | null;
  liquidations: string | null;
}

export interface PlanResponse {
  mode: "live" | "snapshot";
  asOf: string;
  snapshotAsOf: string;
  plan: HedgePlan;
  sources: Sources;
  receipts: Receipt[];
  notes: string[];
  policy: Pick<TrustPolicy, "maxVenueRank" | "capacityShare" | "maxOiToVolume"> & { venueSlugs: string[] };
  credits?: { used: number; left: number };
}


function resolve(snap: Snapshot, req: PlanRequest): { coins: Array<Coin & { amount: number }>; unknown: string[] } {
  const byId = new Map(snap.universe.map((c) => [c.id, c]));
  const coins: Array<Coin & { amount: number }> = [];
  const unknown: string[] = [];
  for (const h of req.holdings) {
    let c: Coin | undefined;
    if (h.id !== undefined) c = byId.get(h.id);
    else {
      const sym = h.symbol!.toUpperCase();
      // Symbols collide (dozens of coins call themselves BTC): take the highest-ranked one.
      c = snap.universe.filter((x) => x.symbol.toUpperCase() === sym).sort((a, b) => a.rank - b.rank)[0];
    }
    if (!c) unknown.push(h.id !== undefined ? `id ${h.id}` : h.symbol!);
    else {
      const existing = coins.find((x) => x.id === c!.id);
      if (existing) existing.amount += h.amount;
      else coins.push({ ...c, amount: h.amount });
    }
  }
  return { coins, unknown };
}

function receiptFor(snap: Snapshot, endpoint: string, id?: number): string | null {
  const r = snap.receipts.find(
    (x) => x.endpoint === endpoint && (id === undefined || (x.params.id ?? "").split(",").includes(String(id))),
  );
  return r?.id ?? null;
}

export async function planHedge(input: unknown, client = "local"): Promise<PlanResponse> {
  const parsed = PlanRequestSchema.safeParse(input);
  if (!parsed.success) throw new PlanInputError(parsed.error.issues.map((i) => i.message).join("; "));
  const req = parsed.data;
  const snap = loadSnapshot();
  const { coins, unknown } = resolve(snap, req);
  if (unknown.length) throw new PlanInputError(`not in the CoinMarketCap top 500: ${unknown.join(", ")}`);

  const policy: TrustPolicy = { ...DEFAULT_POLICY, venueSlugs: req.venues?.length ? req.venues : undefined };
  const notes: string[] = [];
  const receipts: Receipt[] = [];
  const sources: Sources = { price: {}, perps: {}, history: {}, venues: null, liquidations: null };
  const take = <T>(r: WithReceipts<T>) => {
    receipts.push(...r.receipts);
    return r.data;
  };

  let mode: "live" | "snapshot" = "snapshot";
  let creditsBefore: number | null = null;
  const wantsLive = !req.snapshot && Boolean(process.env.CMC_PRO_API_KEY);
  const denied = wantsLive ? liveBudgetDenied(client) : null;
  // A passed check has already reserved the worst case; every path below settles it exactly once.
  const reserved = wantsLive && !denied ? worstCaseCredits() : 0;
  if (denied) notes.push(`Answered from the snapshot: ${denied}.`);
  else if (wantsLive) {
    try {
      const usage = (await getKeyUsage()).data;
      creditsBefore = usage.creditsLeft;
      if (usage.creditsLeft >= CREDIT_RESERVE) mode = "live";
      else notes.push(`Live CoinMarketCap credits are reserved (${usage.creditsLeft} left this month); this plan uses the snapshot.`);
    } catch (e) {
      notes.push(`CoinMarketCap key check failed (${(e as Error).message}); this plan uses the snapshot.`);
    }
  } else if (req.snapshot) notes.push("Snapshot mode requested.");

  let venues: Venue[] = snap.venues;
  let perps: PerpMarket[] = snap.perps;
  let liqRows: LiqRow[] = snap.liquidations.coins;
  const prices = new Map(coins.map((c) => [c.id, c.priceUsd]));

  // Live receipts are kept aside and only become part of the answer if every live call succeeds.
  const liveReceipts: Receipt[] = [];
  const takeLive = <T>(r: WithReceipts<T>) => {
    liveReceipts.push(...r.receipts);
    return r.data;
  };
  try {
    if (mode === "live") await runLive();
  } finally {
    // Release the reservation, keeping what was charged even when a later call failed.
    if (reserved) settleCredits(reserved, chargedCredits(liveReceipts));
  }
  async function runLive(): Promise<void> {
    const ls: Sources = { price: {}, perps: {}, history: {}, venues: null, liquidations: null };
    try {
      const vr = await getDerivVenues();
      const liveVenues = takeLive(vr);
      ls.venues = vr.receipts[0].id;
      const qr = await getQuotes(coins.map((c) => c.id));
      const livePrices = new Map<number, number>();
      for (const q of takeLive(qr)) {
        livePrices.set(q.id, q.priceUsd);
        ls.price[q.id] = qr.receipts[0].id;
      }
      const priced = new Map([...prices, ...livePrices]);
      // Fresh perps for every holding (largest first); past the per-plan cap the rest keep snapshot perps.
      const live = new Map<number, PerpMarket[]>();
      const stale: string[] = [];
      let liveCalls = 0;
      for (const c of coins.filter((x) => !x.isStable).sort((a, b) => b.amount * b.priceUsd - a.amount * a.priceUsd)) {
        if (++liveCalls > LIMITS.liveCallsPerPlan) {
          stale.push(c.symbol);
          continue;
        }
        const pr = await getPerpsByCrypto(c.id);
        live.set(c.id, takeLive(pr));
        ls.perps[c.id] = pr.receipts[0].id;
      }
      const merge = () => [...snap.perps.filter((m) => !live.has(m.baseId)), ...[...live.values()].flat()];
      // A first pass learns which proxy instruments the plan uses; refresh those too.
      const firstIdx = indexMarkets(merge(), liveVenues, snap.universe, snap.returns, policy);
      const firstPlan = buildPlan(toHoldings(coins, priced), { returns: snap.returns, ...firstIdx, liquidations: new Map() });
      for (const inst of firstPlan.instruments) {
        if (live.has(inst.id)) continue;
        if (++liveCalls > LIMITS.liveCallsPerPlan) {
          stale.push(inst.symbol);
          continue;
        }
        const pr = await getPerpsByCrypto(inst.id);
        live.set(inst.id, takeLive(pr));
        ls.perps[inst.id] = pr.receipts[0].id;
      }
      // Liquidations for the instruments the final plan actually shorts.
      const finalIdx = indexMarkets(merge(), liveVenues, snap.universe, snap.returns, policy);
      const finalIds = buildPlan(toHoldings(coins, priced), { returns: snap.returns, ...finalIdx, liquidations: new Map() }).instruments.map((i) => i.id);
      let liveLiq: LiqRow[] = [];
      if (finalIds.length) {
        const lr = await getLiquidations({ ids: finalIds });
        liveLiq = takeLive(lr);
        ls.liquidations = lr.receipts[0]?.id ?? null;
      }
      // Every call succeeded: commit.
      venues = liveVenues;
      perps = merge();
      if (finalIds.length) liqRows = liveLiq;
      for (const [id, p] of livePrices) prices.set(id, p);
      Object.assign(sources, ls);
      receipts.push(...liveReceipts);
      if (stale.length) notes.push(`Per-plan live call cap reached: perp markets for ${stale.join(", ")} come from the snapshot.`);
    } catch (e) {
      mode = "snapshot";
      const spent = chargedCredits(liveReceipts);
      notes.push(
        `A live CoinMarketCap call failed (${e instanceof CmcError ? `${e.code} on ${e.endpoint}` : (e as Error).message}) after ${spent} credit${spent === 1 ? "" : "s"}; this plan uses the snapshot.`,
      );
    }
  }

  const idx = indexMarkets(perps, venues, snap.universe, snap.returns, policy);
  const plan = buildPlan(toHoldings(coins, prices), {
    returns: snap.returns,
    marketsByBase: idx.marketsByBase,
    instruments: idx.instruments,
    liquidations: new Map(liqRows.map((l) => [l.id, l])),
  }, req.horizonDays ?? 7);

  // Fill sources from the snapshot wherever no live receipt backs a number.
  const ids = new Set([...coins.map((c) => c.id), ...plan.instruments.map((i) => i.id)]);
  for (const id of ids) {
    sources.price[id] ??= receiptFor(snap, "/v3/cryptocurrency/listings/latest") ?? "";
    sources.history[id] = receiptFor(snap, "/v3/cryptocurrency/quotes/historical", id) ?? "";
    if (!sources.perps[id]) {
      const venueIds = new Set((idx.marketsByBase.get(id) ?? []).map((m) => m.venueId));
      const r = snap.receipts.find((x) => x.endpoint === "/v5/exchange/derivatives/market-pairs/list/latest" && venueIds.has(Number(x.params.exchange_id)));
      if (r) sources.perps[id] = r.id;
    }
  }
  sources.venues ??= receiptFor(snap, "/v5/exchange/derivatives/list");
  sources.liquidations ??= receiptFor(snap, "/v5/derivatives/liquidations/cryptocurrency/list/latest");
  const usedIds = new Set([...Object.values(sources.price), ...Object.values(sources.perps), ...Object.values(sources.history), sources.venues, sources.liquidations].filter(Boolean) as string[]);
  const allReceipts = dedupeReceipts([...receipts.filter((r) => r.endpoint !== "/v1/key/info"), ...snap.receipts.filter((r) => usedIds.has(r.id))]);

  let credits: PlanResponse["credits"];
  if (mode === "live" && creditsBefore !== null) {
    const used = chargedCredits(receipts);
    credits = { used, left: creditsBefore - used };
  }
  if (mode === "snapshot" && !notes.length) notes.push("Prices and perp markets come from the dated snapshot.");

  return {
    mode,
    asOf: mode === "live" ? new Date().toISOString() : snap.meta.asOf,
    snapshotAsOf: snap.meta.asOf,
    plan,
    sources,
    receipts: allReceipts,
    notes,
    policy: { maxVenueRank: policy.maxVenueRank, capacityShare: policy.capacityShare, maxOiToVolume: policy.maxOiToVolume, venueSlugs: policy.venueSlugs ?? [] },
    credits,
  };
}

function toHoldings(coins: Array<Coin & { amount: number }>, prices: Map<number, number>): HoldingInput[] {
  return coins.map((c) => ({
    id: c.id,
    symbol: c.symbol,
    name: c.name,
    amount: c.amount,
    priceUsd: prices.get(c.id) ?? c.priceUsd,
    tags: sectorTags(c.tags),
    isStable: c.isStable,
  }));
}

/** Search the snapshot universe by symbol or name, highest rank first. */
export function searchCoins(q: string, limit = 8): Array<Pick<Coin, "id" | "symbol" | "name" | "rank" | "priceUsd" | "isStable">> {
  const snap = loadSnapshot();
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return snap.universe
    .filter((c) => c.symbol.toLowerCase().startsWith(s) || c.name.toLowerCase().includes(s) || String(c.id) === s)
    .sort((a, b) => (a.symbol.toLowerCase() === s ? -1 : 0) - (b.symbol.toLowerCase() === s ? -1 : 0) || a.rank - b.rank)
    .slice(0, limit)
    .map(({ id, symbol, name, rank, priceUsd, isStable }) => ({ id, symbol, name, rank, priceUsd, isStable }));
}
