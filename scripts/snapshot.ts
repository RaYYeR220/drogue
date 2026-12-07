/**
 * Take a dated snapshot of everything the planner, the census and the evaluation need:
 * derivatives venues, the top of the market, every perpetual on CoinMarketCap's top-ranked
 * derivatives venues, rolling liquidations, and a year of daily closes.
 *
 *   CMC_DISK_CACHE=.cache/cmc npx tsx scripts/snapshot.ts            # estimate only
 *   CMC_DISK_CACHE=.cache/cmc npx tsx scripts/snapshot.ts --confirm  # fetch and write data/
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "./env";
import {
  getDailyHistory,
  getDerivVenues,
  getGlobalLiquidations,
  getKeyUsage,
  getListings,
  getLiquidations,
  getPerpsByExchange,
} from "../src/cmc/endpoints";
import type { Receipt } from "../src/cmc/receipt";
import type { PerpMarket } from "../src/domain/types";
import { packHistory } from "../src/server/history";

loadEnv();
const confirm = process.argv.includes("--confirm");
const UNIVERSE = 400;
const VENUE_RANK = 25;
const DAYS = 365;
const out = path.resolve("data");
const receipts: Receipt[] = [];
const keep = <T>(r: { data: T; receipts: Receipt[] }) => {
  receipts.push(...r.receipts);
  return r.data;
};

async function main() {
  const before = keep(await getKeyUsage({ ttlSec: 0, cacheDir: null }));
  console.log(`credits left this month: ${before.creditsLeft} / ${before.creditLimit}`);

  const venues = keep(await getDerivVenues());
  const listings = keep(await getListings(500));
  const universe = listings.filter((c) => !c.isStable).slice(0, UNIVERSE);
  const topVenues = venues.filter((v) => v.rank <= VENUE_RANK).sort((a, b) => a.rank - b.rank);

  const perps: PerpMarket[] = [];
  for (const v of topVenues) {
    const ms = keep(await getPerpsByExchange(v.id));
    perps.push(...ms.filter((m) => m.oiUsd >= 100_000 || m.vol24hUsd >= 1_000_000));
    console.log(`  ${v.rank.toString().padStart(2)} ${v.name.padEnd(14)} ${ms.length} perps`);
  }

  // Liquid perp underlyings outside the top 400 still matter as proxy instruments.
  const oiByBase = new Map<number, number>();
  for (const m of perps) if (!m.exclusions.length && !m.outlier) oiByBase.set(m.baseId, (oiByBase.get(m.baseId) ?? 0) + m.oiUsd);
  const inUniverse = new Set(universe.map((c) => c.id));
  const extraIds = [...oiByBase.entries()].filter(([id, oi]) => oi >= 20_000_000 && !inUniverse.has(id)).map(([id]) => id);
  const historyIds = [...inUniverse, ...extraIds];
  const estimate = Math.ceil((historyIds.length * DAYS) / 100);
  console.log(`history: ${historyIds.length} coins × ${DAYS} days ≈ ${estimate} credits (before disk cache)`);
  if (!confirm) {
    console.log("dry run: pass --confirm to fetch history and write data/");
    return;
  }

  const liquidations = keep(await getLiquidations({ limit: 500 }));
  const globalLiq = keep(await getGlobalLiquidations());
  const history = keep(await getDailyHistory(historyIds, DAYS));
  const after = keep(await getKeyUsage({ ttlSec: 0, cacheDir: null }));
  const asOf = new Date().toISOString();

  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) => writeFileSync(path.join(out, name), JSON.stringify(value));
  write("venues.json", venues);
  write("universe.json", listings);
  write("perps.json", perps);
  write("liquidations.json", { global: globalLiq, coins: liquidations });
  write("history.json", packHistory(history));
  write(
    "receipts.json",
    receipts.filter((r) => r.endpoint !== "/v1/key/info").map((r) => ({ ...r, tier: "snapshot" as const, fetchedAt: r.fetchedAt })),
  );
  write("meta.json", {
    asOf,
    universe: universe.length,
    perps: perps.length,
    venues: topVenues.length,
    historyCoins: history.length,
    historyDays: DAYS,
    creditsUsed: before.creditsLeft - after.creditsLeft,
  });
  console.log(`wrote data/ (as of ${asOf}); credits used: ${before.creditsLeft - after.creditsLeft}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
