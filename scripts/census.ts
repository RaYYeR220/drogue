/**
 * Perp-coverage census of CoinMarketCap's top 400 (non-stable) coins, from the dated snapshot.
 *   npx tsx scripts/census.ts   → results/census.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { sectorTags } from "../src/cmc/normalize";
import { routeHolding } from "../src/engine/route";
import { DEFAULT_POLICY, trustMarket } from "../src/engine/venues";
import { indexMarkets, loadSnapshot } from "../src/server/snapshot";

const snap = loadSnapshot();
const venueById = new Map(snap.venues.map((v) => [v.id, v]));
const universe = snap.universe.filter((c) => !c.isStable).slice(0, 400);
const idx = indexMarkets(snap.perps, snap.venues, snap.universe, snap.returns, DEFAULT_POLICY);

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);

// 1. Coverage by rank band, and capacity at 1% of trusted OI.
const bands: Array<[number, number]> = [[1, 50], [51, 100], [101, 200], [201, 400]];
const capacityOf = (id: number) => (idx.marketsByBase.get(id) ?? []).reduce((s, m) => s + m.capacityUsd, 0);
const withPerp = universe.filter((c) => (idx.marketsByBase.get(c.id) ?? []).some((m) => m.oiUsd >= 2_000_000));
const byBand = bands.map(([a, b]) => {
  const coins = universe.filter((c) => c.rank >= a && c.rank <= b);
  const covered = coins.filter((c) => withPerp.includes(c));
  return { band: `${a}-${b}`, coins: coins.length, withTrustedPerp: covered.length, pct: pct(covered.length, coins.length) };
});
const capacity = [10_000, 100_000, 1_000_000].map((usd) => {
  const n = universe.filter((c) => capacityOf(c.id) >= usd).length;
  return { usd, coins: n, pct: pct(n, universe.length) };
});
const mcapTotal = universe.reduce((s, c) => s + c.mcapUsd, 0);
const mcapCovered = withPerp.reduce((s, c) => s + c.mcapUsd, 0);

// 2. How much reported open interest CoinMarketCap itself excludes or that fails sanity checks (top-25 venues).
const top25 = snap.perps.filter((m) => (venueById.get(m.venueId)?.rank ?? 999) <= 25);
const reasons = new Map<string, number>();
let oiAll = 0;
let oiTrusted = 0;
let oiCmcExcluded = 0;
for (const m of top25) {
  oiAll += m.oiUsd;
  const v = trustMarket(m, venueById.get(m.venueId), { ...DEFAULT_POLICY, maxVenueRank: 25, minOiUsd: 0 });
  if (v.trusted) oiTrusted += m.oiUsd;
  else reasons.set(v.reason.replace(/\d+/g, "N"), (reasons.get(v.reason.replace(/\d+/g, "N")) ?? 0) + m.oiUsd);
  if (m.exclusions.length || m.outlier) oiCmcExcluded += m.oiUsd;
}
const absurd = top25
  .filter((m) => m.vol24hUsd > 0 && m.oiUsd / m.vol24hUsd > 25)
  .sort((a, b) => b.oiUsd - a.oiUsd)
  .slice(0, 8)
  .map((m) => ({ venue: m.venue, pair: m.pair, oiUsd: Math.round(m.oiUsd), vol24hUsd: Math.round(m.vol24hUsd), cmcExcludes: m.exclusions }));

// 3. Funding: who gets paid to be short right now (trusted markets, top-15 venues).
const funded = idx.trusted.filter((m) => m.fundingPer8h !== null);
const shortsPaid = funded.filter((m) => (m.fundingPer8h ?? 0) > 0);
const oiShortsPaid = shortsPaid.reduce((s, m) => s + m.oiUsd, 0);
const oiFunded = funded.reduce((s, m) => s + m.oiUsd, 0);
const hourly = idx.trusted.filter((m) => m.intervalH === 1).length;
const assumed = idx.trusted.filter((m) => m.intervalAssumed).length;

// 4. Coins without their own perp: how many can a liquid basket stand in for?
const noPerp = universe.filter((c) => !withPerp.includes(c));
const proxyRuns = noPerp.map((c) => {
  const r = routeHolding(
    { id: c.id, symbol: c.symbol, name: c.name, amount: 1, priceUsd: c.priceUsd, tags: sectorTags(c.tags), isStable: false },
    { returns: snap.returns, marketsByBase: idx.marketsByBase, instruments: idx.instruments },
  );
  return { id: c.id, symbol: c.symbol, rank: c.rank, kind: r.kind, r2: r.validationR2, weights: r.weights.map((w) => `${w.ratio.toFixed(2)}×${w.symbol}`).join(" + "), reason: r.reason };
});
const proxied = proxyRuns.filter((r) => r.kind === "PROXY");

const census = {
  asOf: snap.meta.asOf,
  universe: universe.length,
  policy: { maxVenueRank: DEFAULT_POLICY.maxVenueRank, minOiUsd: DEFAULT_POLICY.minOiUsd, capacityShare: DEFAULT_POLICY.capacityShare },
  trustedMarkets: idx.trusted.length,
  trustedVenues: new Set(idx.trusted.map((m) => m.venueId)).size,
  coverage: {
    withTrustedPerp: withPerp.length,
    pct: pct(withPerp.length, universe.length),
    mcapPct: pct(mcapCovered, mcapTotal),
    byBand,
    capacity,
  },
  openInterest: {
    venues: new Set(top25.map((m) => m.venueId)).size,
    markets: top25.length,
    totalUsd: Math.round(oiAll),
    trustedUsd: Math.round(oiTrusted),
    trustedPct: pct(oiTrusted, oiAll),
    cmcExcludedUsd: Math.round(oiCmcExcluded),
    cmcExcludedPct: pct(oiCmcExcluded, oiAll),
    dropReasons: [...reasons.entries()].map(([reason, usd]) => ({ reason, usd: Math.round(usd), pct: pct(usd, oiAll) })).sort((a, b) => b.usd - a.usd),
    absurd,
  },
  funding: {
    markets: funded.length,
    shortsPaidPct: pct(shortsPaid.length, funded.length),
    shortsPaidOiPct: pct(oiShortsPaid, oiFunded),
    medianPer8h: median(funded.map((m) => m.fundingPer8h ?? 0)),
    hourlyMarkets: hourly,
    intervalAssumedMarkets: assumed,
  },
  proxies: {
    coinsWithoutPerp: noPerp.length,
    proxied: proxied.length,
    proxiedPct: pct(proxied.length, noPerp.length),
    medianR2: median(proxied.map((r) => r.r2 ?? 0)),
    naked: proxyRuns.length - proxied.length,
    examples: proxyRuns.slice(0, 40),
  },
  liquidations24h: snap.liquidations.global,
};

mkdirSync("results", { recursive: true });
writeFileSync("results/census.json", JSON.stringify(census, null, 2));
console.log(JSON.stringify({ ...census, proxies: { ...census.proxies, examples: census.proxies.examples.slice(0, 8) } }, null, 2));
