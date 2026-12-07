/**
 * Walk-forward evaluation of Drogue's hedge against naive hedges, on a year of
 * CoinMarketCap daily closes. Every hedge is fitted only on data before its test window.
 *
 *   npx tsx scripts/eval.ts --seed 2 [--bags 100]   → results/eval.json
 *
 * Strategies (bag value normalised to 1, hedge fully filled):
 *   NONE      no hedge
 *   BTC_1TO1  short BTC for the whole bag value
 *   BTC_BETA  short BTC × the bag's fitted beta to BTC (fit window only)
 *   DROGUE    Drogue's route per holding: own perp, proxy basket, or nothing
 * Metric: hedge effectiveness HE = 1 − Var(hedged) / Var(unhedged) over each 30-day test window.
 * Negative control: Drogue's weights applied to instrument returns shifted 15 days (must not work).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { sectorTags } from "../src/cmc/normalize";
import { nnlsRidge, rng, variance } from "../src/engine/linalg";
import { routeHolding, type Route } from "../src/engine/route";
import { DEFAULT_POLICY } from "../src/engine/venues";
import { indexMarkets, loadSnapshot } from "../src/server/snapshot";

const arg = (name: string, dflt: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : dflt;
};
const SEED = arg("seed", 2);
const wArg = process.argv.includes("--windows") ? process.argv[process.argv.indexOf("--windows") + 1] : "5-8";
const [W_FROM, W_TO] = wArg.split("-").map(Number);
const BAGS = arg("bags", 100);
const FIT = 120;
const TEST = 30;
const STEP = 30;
const SHIFT = 15;
const BAG_USD = 25_000;
const BTC = 1;

const snap = loadSnapshot();
const idx = indexMarkets(snap.perps, snap.venues, snap.universe, snap.returns, DEFAULT_POLICY);
const R = snap.returns;
const coins = snap.universe.filter((c) => !c.isStable && c.rank <= 420);
const calendar = R.commonDates([BTC]);
const eligible = coins.filter((c) => R.count(c.id) >= FIT + TEST + 30);

const types: Array<{ name: string; lo: number; hi: number }> = [
  { name: "majors", lo: 1, hi: 30 },
  { name: "mid", lo: 31, hi: 150 },
  { name: "tail", lo: 151, hi: 420 },
];

const rand = rng(SEED);
function dirichlet(n: number): number[] {
  const g = Array.from({ length: n }, () => -Math.log(Math.max(rand(), 1e-12)));
  const s = g.reduce((a, b) => a + b, 0);
  return g.map((x) => x / s);
}
function sample<T>(arr: T[], k: number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

// Test windows: start after the first FIT days of the calendar, every STEP days.
const windows: Array<{ fitEnd: string; test: string[] }> = [];
const allWindows: Array<{ fitEnd: string; test: string[] }> = [];
for (let s = FIT + 1; s + TEST <= calendar.length; s += STEP) allWindows.push({ fitEnd: calendar[s - 1], test: calendar.slice(s, s + TEST) });
windows.push(...allWindows.slice(W_FROM - 1, W_TO));

// A perp does not track spot exactly. Model each DIRECT leg's daily tracking error as noise with
// sd = max(0.05%, 2 × the median |index_basis| CoinMarketCap reports across that coin's trusted markets).
const basisSd = new Map<number, number>();
for (const [id, ms] of idx.marketsByBase) {
  const b = ms.map((m) => Math.abs(m.indexBasis ?? 0)).sort((x, y) => x - y);
  basisSd.set(id, Math.max(0.0005, 2 * (b[Math.floor(b.length / 2)] ?? 0)));
}
const noiseRand = rng(SEED * 7919);
const gauss = () => Math.sqrt(-2 * Math.log(Math.max(noiseRand(), 1e-12))) * Math.cos(2 * Math.PI * noiseRand());

const routeCache = new Map<string, Route>();
function routeFor(id: number, w: number, valueUsd: number): Route {
  const c = snap.universe.find((x) => x.id === id)!;
  const own = (idx.marketsByBase.get(id) ?? []).reduce((s, m) => s + m.capacityUsd, 0);
  const key = `${id}|${w}|${own >= 0.5 * valueUsd}`;
  let r = routeCache.get(key);
  if (!r) {
    r = routeHolding(
      { id, symbol: c.symbol, name: c.name, amount: valueUsd / (c.priceUsd || 1), priceUsd: c.priceUsd || 1, tags: sectorTags(c.tags), isStable: false },
      { returns: R, marketsByBase: idx.marketsByBase, instruments: idx.instruments, until: windows[w].fitEnd },
    );
    routeCache.set(key, r);
  }
  return r;
}

const he = (unhedged: number[], hedged: number[]) => {
  const v = variance(unhedged);
  return v > 0 ? 1 - variance(hedged) / v : 0;
};
const worst7 = (x: number[]) => {
  let w = 0;
  for (let t = 6; t < x.length; t++) w = Math.min(w, x.slice(t - 6, t + 1).reduce((a, b) => a + b, 0));
  return w;
};
const shifted = (id: number, dates: string[]) =>
  dates.map((d) => {
    const i = calendar.indexOf(d);
    const j = i - SHIFT;
    return j >= 0 ? R.get(id)?.get(calendar[j]) ?? 0 : 0;
  });
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
};
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const q = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
};

type Row = { type: string; bag: number; window: number; he: Record<string, number>; worst7: Record<string, number>; proxyHe?: { drogue: number; btcBeta: number; share: number } };
const rows: Row[] = [];
const bagsOut: Array<{ type: string; bag: number; holdings: Array<{ symbol: string; weight: number }> }> = [];

for (const t of types) {
  const pool = eligible.filter((c) => c.rank >= t.lo && c.rank <= t.hi);
  for (let b = 0; b < BAGS; b++) {
    const n = 4 + Math.floor(rand() * 5);
    const picks = sample(pool, n);
    const wts = dirichlet(picks.length);
    bagsOut.push({ type: t.name, bag: b, holdings: picks.map((c, i) => ({ symbol: c.symbol, weight: Number(wts[i].toFixed(4)) })) });

    windows.forEach((win, wi) => {
      const routes = picks.map((c, i) => routeFor(c.id, wi, wts[i] * BAG_USD));
      const hedgeIds = [...new Set(routes.flatMap((r) => r.weights.map((x) => x.id)))];
      const ids = [...new Set([...picks.map((c) => c.id), ...hedgeIds, BTC])];
      const test = R.commonDates(ids, { from: win.test[0], until: win.test[win.test.length - 1] });
      if (test.length < 20) return;
      const fitDates = R.commonDates([...picks.map((c) => c.id), BTC], { days: FIT, until: win.fitEnd });

      const bagRet = (dates: string[]) => dates.map((_, k) => picks.reduce((s, c, i) => s + wts[i] * R.vector(c.id, dates)[k], 0));
      const p = bagRet(test);
      const btc = R.vector(BTC, test);

      // Fitted beta of the bag to BTC (fit window only).
      const pFit = bagRet(fitDates);
      const beta = nnlsRidge(R.vector(BTC, fitDates).map((x) => [x]), pFit, 0)[0] ?? 0;

      const noise = new Map(routes.map((r, i) => [i, test.map(() => (r.kind === "DIRECT" ? gauss() * (basisSd.get(picks[i].id) ?? 0.0005) : 0))]));
      const hedgeRet = (useShift: boolean) =>
        test.map((_, k) =>
          routes.reduce(
            (s, r, i) => s + r.weights.reduce((a, w) => a + wts[i] * w.ratio * ((useShift ? shifted(w.id, test)[k] : R.vector(w.id, test)[k]) + noise.get(i)![k]), 0),
            0,
          ),
        );
      const qd = hedgeRet(false);
      const qneg = hedgeRet(true);
      const series: Record<string, number[]> = {
        NONE: p,
        BTC_1TO1: p.map((x, k) => x - btc[k]),
        BTC_BETA: p.map((x, k) => x - beta * btc[k]),
        DROGUE: p.map((x, k) => x - qd[k]),
        NEG_CONTROL: p.map((x, k) => x - qneg[k]),
      };
      const row: Row = { type: t.name, bag: b, window: wi, he: {}, worst7: {} };
      for (const [k, v] of Object.entries(series)) {
        row.he[k] = he(p, v);
        row.worst7[k] = worst7(v);
      }

      // The non-trivial part: holdings without a usable own perp.
      const proxyIdx = routes.map((r, i) => (r.kind === "PROXY" || r.kind === "NAKED" ? i : -1)).filter((i) => i >= 0);
      if (proxyIdx.length) {
        const share = proxyIdx.reduce((s, i) => s + wts[i], 0);
        const sub = test.map((_, k) => proxyIdx.reduce((s, i) => s + (wts[i] / share) * R.vector(picks[i].id, test)[k], 0));
        const subFit = fitDates.map((_, k) => proxyIdx.reduce((s, i) => s + (wts[i] / share) * R.vector(picks[i].id, fitDates)[k], 0));
        const subBeta = nnlsRidge(R.vector(BTC, fitDates).map((x) => [x]), subFit, 0)[0] ?? 0;
        const subDrogue = test.map((_, k) =>
          proxyIdx.reduce((s, i) => s + (wts[i] / share) * routes[i].weights.reduce((a, w) => a + w.ratio * R.vector(w.id, test)[k], 0), 0),
        );
        row.proxyHe = {
          drogue: he(sub, sub.map((x, k) => x - subDrogue[k])),
          btcBeta: he(sub, sub.map((x, k) => x - subBeta * btc[k])),
          share,
        };
      }
      rows.push(row);
    });
  }
}

const strategies = ["NONE", "BTC_1TO1", "BTC_BETA", "DROGUE", "NEG_CONTROL"];
const summary = Object.fromEntries(
  types.map((t) => {
    const rs = rows.filter((r) => r.type === t.name);
    const pr = rs.filter((r) => r.proxyHe);
    return [
      t.name,
      {
        windows: rs.length,
        medianHE: Object.fromEntries(strategies.map((s) => [s, median(rs.map((r) => r.he[s]))])),
        p25HE: Object.fromEntries(strategies.map((s) => [s, q(rs.map((r) => r.he[s]), 0.25)])),
        medianWorst7: Object.fromEntries(strategies.map((s) => [s, median(rs.map((r) => r.worst7[s]))])),
        drogueBeatsBtcBeta: rs.filter((r) => r.he.DROGUE > r.he.BTC_BETA).length / Math.max(1, rs.length),
        harmRate: Object.fromEntries(strategies.map((st) => [st, rs.filter((r) => r.he[st] < 0).length / Math.max(1, rs.length)])),
        proxyOnly: {
          windows: pr.length,
          medianShareOfBag: median(pr.map((r) => r.proxyHe!.share)),
          medianHE: { DROGUE: median(pr.map((r) => r.proxyHe!.drogue)), BTC_BETA: median(pr.map((r) => r.proxyHe!.btcBeta)) },
          meanHE: { DROGUE: mean(pr.map((r) => r.proxyHe!.drogue)), BTC_BETA: mean(pr.map((r) => r.proxyHe!.btcBeta)) },
          p10HE: { DROGUE: q(pr.map((r) => r.proxyHe!.drogue), 0.1), BTC_BETA: q(pr.map((r) => r.proxyHe!.btcBeta), 0.1) },
          harmRate: { DROGUE: pr.filter((r) => r.proxyHe!.drogue < 0).length / Math.max(1, pr.length), BTC_BETA: pr.filter((r) => r.proxyHe!.btcBeta < 0).length / Math.max(1, pr.length) },
          drogueBeats: pr.filter((r) => r.proxyHe!.drogue > r.proxyHe!.btcBeta).length / Math.max(1, pr.length),
        },
      },
    ];
  }),
);

// Pre-registered targets (eval/PREREGISTRATION.md), checked mechanically.
const typeNames = types.map((t) => t.name);
const pooled = rows.filter((r) => r.proxyHe);
const pooledHarm = (k: "drogue" | "btcBeta") => pooled.filter((r) => r.proxyHe![k] < 0).length / Math.max(1, pooled.length);
const pooledMean = (k: "drogue" | "btcBeta") => mean(pooled.map((r) => r.proxyHe![k]));
const S = summary as Record<string, { medianHE: Record<string, number>; harmRate: Record<string, number> }>;
const targets = [
  { id: 1, text: "Whole bags: DROGUE median HE > BTC_BETA median HE in every bag type", pass: typeNames.every((t) => S[t].medianHE.DROGUE > S[t].medianHE.BTC_BETA) },
  { id: 2, text: "Whole bags: DROGUE harm rate <= BTC_BETA harm rate in every bag type", pass: typeNames.every((t) => S[t].harmRate.DROGUE <= S[t].harmRate.BTC_BETA) },
  { id: 3, text: "NEG_CONTROL median HE < 0 in every bag type", pass: typeNames.every((t) => S[t].medianHE.NEG_CONTROL < 0) },
  { id: 4, text: "Perp-less holdings, pooled: DROGUE harm rate < BTC_BETA harm rate", pass: pooledHarm("drogue") < pooledHarm("btcBeta"), values: { DROGUE: pooledHarm("drogue"), BTC_BETA: pooledHarm("btcBeta") } },
  { id: 5, text: "Perp-less holdings, pooled: DROGUE mean HE > BTC_BETA mean HE", pass: pooledMean("drogue") > pooledMean("btcBeta"), values: { DROGUE: pooledMean("drogue"), BTC_BETA: pooledMean("btcBeta") } },
];

const routeMix: Record<string, number> = {};
for (const r of routeCache.values()) routeMix[r.kind] = (routeMix[r.kind] ?? 0) + 1;

const out = {
  asOf: snap.meta.asOf,
  seed: SEED,
  design: { windowsUsed: wArg, bagsPerType: BAGS, holdings: "4 to 8 coins each with random weights", bagUsd: BAG_USD, fitDays: FIT, testDays: TEST, stepDays: STEP, windows: windows.length, negControlShiftDays: SHIFT },
  windows: windows.map((w) => ({ fitEnd: w.fitEnd, testFrom: w.test[0], testTo: w.test[w.test.length - 1] })),
  summary,
  targets,
  pooledPerpless: { windows: pooled.length },
  routeMix,
  bags: bagsOut,
};
mkdirSync("results", { recursive: true });
writeFileSync(`results/eval${process.argv.includes("--pilot") ? "-pilot" : ""}.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ seed: SEED, windows: windows.length, summary, targets, routeMix }, null, 1));
