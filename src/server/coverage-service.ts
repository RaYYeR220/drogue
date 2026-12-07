import { getKeyUsage, getPerpsByCrypto } from "@/cmc/endpoints";
import type { Receipt } from "@/cmc/receipt";
import type { PerpMarket } from "@/domain/types";
import { DEFAULT_POLICY, enrichMarket, pickVenues, trustMarket, type Leg } from "@/engine/venues";
import { chargedCredits } from "@/cmc/receipt";
import { CREDIT_RESERVE, liveBudgetDenied, settleCredits, worstCaseCredits } from "./limits";
import { PlanInputError } from "./plan-service";
import { loadSnapshot } from "./snapshot";

export interface CoverageMarket {
  venue: string;
  venueSlug: string;
  venueRank: number | null;
  pair: string;
  oiUsd: number;
  vol24hUsd: number;
  fundingPer8h: number | null;
  intervalH: number | null;
  intervalAssumed: boolean | null;
  capacityUsd: number;
  trusted: boolean;
  whyNot?: string;
}

export interface Coverage {
  mode: "live" | "snapshot";
  asOf: string;
  coin: { id: number; symbol: string; name: string; rank: number };
  markets: CoverageMarket[];
  trustedOiUsd: number;
  capacityUsd: number;
  /** How a short of `notionalUsd` would be split, if asked. */
  legs?: Leg[];
  uncoveredUsd?: number;
  receipts: Receipt[];
}

export async function coverage(sel: { id?: number; symbol?: string; notionalUsd?: number; venues?: string[] }, client = "local"): Promise<Coverage> {
  const snap = loadSnapshot();
  const coin = sel.id !== undefined
    ? snap.universe.find((c) => c.id === sel.id)
    : snap.universe.filter((c) => c.symbol.toUpperCase() === (sel.symbol ?? "").toUpperCase()).sort((a, b) => a.rank - b.rank)[0];
  if (!coin) throw new PlanInputError(`not in the CoinMarketCap top 500: ${sel.id ?? sel.symbol}`);

  let mode: "live" | "snapshot" = "snapshot";
  let markets: PerpMarket[] = snap.perps.filter((m) => m.baseId === coin.id);
  let receipts: Receipt[] = [];
  if (process.env.CMC_PRO_API_KEY && !liveBudgetDenied(client)) {
    // liveBudgetDenied reserved the worst case; settle it once below.
    let spent = 0;
    try {
      if ((await getKeyUsage()).data.creditsLeft >= CREDIT_RESERVE) {
        const r = await getPerpsByCrypto(coin.id);
        spent = chargedCredits(r.receipts);
        markets = r.data;
        receipts = r.receipts;
        mode = "live";
      }
    } catch {
      mode = "snapshot";
    } finally {
      settleCredits(worstCaseCredits(), spent);
    }
  }
  const policy = { ...DEFAULT_POLICY, venueSlugs: sel.venues?.length ? sel.venues : undefined };
  const venues = new Map(snap.venues.map((v) => [v.id, v]));
  const rows: CoverageMarket[] = markets
    .map((m) => {
      const v = venues.get(m.venueId);
      const verdict = trustMarket(m, v, policy);
      const e = v ? enrichMarket(m, v, policy) : null;
      return {
        venue: m.venue,
        venueSlug: m.venueSlug,
        venueRank: v?.rank ?? null,
        pair: m.pair,
        oiUsd: m.oiUsd,
        vol24hUsd: m.vol24hUsd,
        fundingPer8h: e?.fundingPer8h ?? null,
        intervalH: e?.intervalH ?? null,
        intervalAssumed: e?.intervalAssumed ?? null,
        capacityUsd: verdict.trusted ? m.oiUsd * policy.capacityShare : 0,
        trusted: verdict.trusted,
        ...(verdict.trusted ? {} : { whyNot: verdict.reason }),
      };
    })
    .sort((a, b) => Number(b.trusted) - Number(a.trusted) || b.oiUsd - a.oiUsd);
  const trusted = markets.filter((m) => trustMarket(m, venues.get(m.venueId), policy).trusted).map((m) => enrichMarket(m, venues.get(m.venueId)!, policy));
  const out: Coverage = {
    mode,
    asOf: mode === "live" ? new Date().toISOString() : snap.meta.asOf,
    coin: { id: coin.id, symbol: coin.symbol, name: coin.name, rank: coin.rank },
    markets: rows,
    trustedOiUsd: trusted.reduce((s, m) => s + m.oiUsd, 0),
    capacityUsd: trusted.reduce((s, m) => s + m.capacityUsd, 0),
    receipts: receipts.length ? receipts : snap.receipts.filter((r) => r.endpoint === "/v5/exchange/derivatives/market-pairs/list/latest" && new Set(markets.map((m) => String(m.venueId))).has(r.params.exchange_id)),
  };
  if (sel.notionalUsd && sel.notionalUsd > 0) {
    const pv = pickVenues(trusted, sel.notionalUsd);
    out.legs = pv.legs;
    out.uncoveredUsd = pv.uncoveredUsd;
  }
  return out;
}
