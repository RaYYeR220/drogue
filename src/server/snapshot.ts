import { readFileSync } from "node:fs";
import path from "node:path";
import type { Receipt } from "@/cmc/receipt";
import type { Coin, LiqRow, PerpMarket, Series, Venue } from "@/domain/types";
import type { GlobalLiq } from "@/cmc/endpoints";
import { sectorTags } from "@/cmc/normalize";
import { ReturnStore } from "@/engine/returns";
import { DEFAULT_ROUTE_CONFIG, type Instrument } from "@/engine/route";
import { DEFAULT_POLICY, trustedMarkets, type TrustPolicy, type TrustedMarket } from "@/engine/venues";
import { unpackHistory, type PackedHistory } from "./history";

export interface SnapshotMeta {
  asOf: string;
  universe: number;
  perps: number;
  venues: number;
  historyCoins: number;
  historyDays: number;
  creditsUsed: number;
}

export interface Snapshot {
  meta: SnapshotMeta;
  venues: Venue[];
  universe: Coin[];
  perps: PerpMarket[];
  liquidations: { global: GlobalLiq; coins: LiqRow[] };
  series: Series[];
  returns: ReturnStore;
  receipts: Receipt[];
}

let cached: Snapshot | null = null;

const TOKENIZED = /^tokenized/;

export function loadSnapshot(dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "data")): Snapshot {
  if (cached) return cached;
  const read = <T>(name: string): T => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as T;
  const series = unpackHistory(read<PackedHistory>("history.json"));
  cached = {
    meta: read<SnapshotMeta>("meta.json"),
    venues: read<Venue[]>("venues.json"),
    universe: read<Coin[]>("universe.json"),
    perps: read<PerpMarket[]>("perps.json"),
    liquidations: read<{ global: GlobalLiq; coins: LiqRow[] }>("liquidations.json"),
    series,
    returns: new ReturnStore(series),
    receipts: read<Receipt[]>("receipts.json"),
  };
  return cached;
}

export interface MarketIndex {
  trusted: TrustedMarket[];
  marketsByBase: Map<number, TrustedMarket[]>;
  instruments: Instrument[];
}

/** Trusted perp markets grouped by base asset, plus the liquid underlyings usable as proxies. */
export function indexMarkets(
  perps: PerpMarket[],
  venues: Venue[],
  coins: Coin[],
  returns: ReturnStore,
  policy: TrustPolicy = DEFAULT_POLICY,
): MarketIndex {
  const trusted = trustedMarkets(perps, new Map(venues.map((v) => [v.id, v])), policy);
  const marketsByBase = new Map<number, TrustedMarket[]>();
  for (const m of trusted) {
    const arr = marketsByBase.get(m.baseId);
    if (arr) arr.push(m);
    else marketsByBase.set(m.baseId, [m]);
  }
  // Proxies come only from deep crypto perps: no tokenized stocks, commodities or gold.
  const cryptoCoins = coins.filter((c) => !c.isStable && !c.tags.some((t) => TOKENIZED.test(t)));
  const tagsOf = new Map(cryptoCoins.map((c) => [c.id, sectorTags(c.tags)]));
  const instruments: Instrument[] = [...marketsByBase.entries()]
    .filter(([id]) => tagsOf.has(id))
    .map(([id, ms]) => ({ id, symbol: ms[0].baseSymbol, oiUsd: ms.reduce((s, m) => s + m.oiUsd, 0), tags: tagsOf.get(id) ?? [] }))
    .filter((i) => i.oiUsd >= DEFAULT_ROUTE_CONFIG.proxyMinOiUsd && returns.count(i.id) >= DEFAULT_ROUTE_CONFIG.minHistory)
    .sort((a, b) => b.oiUsd - a.oiUsd);
  return { trusted, marketsByBase, instruments };
}
