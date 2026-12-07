#!/usr/bin/env -S npx tsx
/**
 * Drogue from the terminal.
 *   npx tsx bin/drogue.ts plan SOL:220 LINK:900 NEXO:2000 USDC:3000 [--venues binance,hyperliquid] [--snapshot] [--json]
 *   npx tsx bin/drogue.ts coverage SOL [--size 50000]
 */
import { loadEnv } from "../scripts/env";
import { coverage } from "../src/server/coverage-service";
import { planHedge } from "../src/server/plan-service";

loadEnv();
async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (n: string) => rest.includes(`--${n}`);
  const opt = (n: string) => (rest.includes(`--${n}`) ? rest[rest.indexOf(`--${n}`) + 1] : undefined);
  const usd = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;

  if (cmd === "plan") {
    const holdings = rest.filter((a) => /^[^-].*:\d/.test(a)).map((a) => {
      const [s, n] = a.split(":");
      return /^\d+$/.test(s) ? { id: Number(s), amount: Number(n) } : { symbol: s, amount: Number(n) };
    });
    const r = await planHedge({ holdings, venues: opt("venues")?.split(","), snapshot: flag("snapshot") });
    if (flag("json")) console.log(JSON.stringify(r, null, 2));
    else {
      const p = r.plan;
      console.log(`${r.mode} · ${r.asOf} · bag ${usd(p.valueUsd)}`);
      for (const h of p.holdings) console.log(`  ${h.symbol.padEnd(8)} ${usd(h.valueUsd).padStart(10)}  ${h.route.kind.padEnd(6)} ${h.route.reason}`);
      console.log("shorts");
      for (const i of p.instruments) for (const l of i.legs) console.log(`  ${l.baseSymbol.padEnd(8)} ${usd(l.notionalUsd).padStart(10)}  ${l.venue} ${l.pair}  ${l.carryUsd >= 0 ? "+" : "-"}${usd(Math.abs(l.carryUsd))}/wk`);
      console.log(`funding ${p.carryUsd >= 0 ? "+" : "-"}${usd(Math.abs(p.carryUsd))}/wk · fees ${usd(p.feesUsd)} · unhedgeable ${usd(p.nakedValueUsd)}`);
      if (p.risk.worstWeek) console.log(`worst week ${p.risk.worstWeek.start}→${p.risk.worstWeek.end}: ${usd(p.risk.worstWeek.unhedgedUsd)} unhedged, ${usd(p.risk.worstWeek.hedgedUsd)} hedged`);
      for (const n of r.notes) console.log(`note: ${n}`);
      console.log(`receipts: ${r.receipts.length} (${[...new Set(r.receipts.map((x) => x.endpoint))].join(", ")})`);
    }
  } else if (cmd === "coverage") {
    const s = rest.find((a) => !a.startsWith("--"))!;
    const c = await coverage(/^\d+$/.test(s) ? { id: Number(s), notionalUsd: Number(opt("size") ?? 0) } : { symbol: s, notionalUsd: Number(opt("size") ?? 0) });
    console.log(`${c.coin.name} · ${c.mode} · trusted OI ${usd(c.trustedOiUsd)} · capacity ${usd(c.capacityUsd)}`);
    for (const m of c.markets.slice(0, 20)) console.log(`  ${m.trusted ? "✓" : "✗"} ${m.venue.padEnd(14)} ${m.pair.padEnd(12)} OI ${usd(m.oiUsd).padStart(14)} ${m.whyNot ?? ""}`);
    if (c.legs) for (const l of c.legs) console.log(`  → ${l.venue} ${usd(l.notionalUsd)}`);
  } else {
    console.log("usage: drogue plan SYMBOL:AMOUNT ... [--venues a,b] [--snapshot] [--json] | drogue coverage SYMBOL [--size USD]");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
