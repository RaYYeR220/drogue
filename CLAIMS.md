# Claims and the evidence behind them

Every public statement about Drogue, tagged by evidence tier.

- **REPRODUCIBLE:** a script in this repo regenerates it from the committed snapshot.
- **VERIFIED-LIVE:** the running app shows it against live CoinMarketCap data.
- **MODELED:** it rests on an assumption, which is stated.
- **NOT-CLAIMED:** we explicitly do not claim it.

| Claim | Tier | Evidence | Reproduce |
|---|---|---|---|
| On held-out windows, Drogue's hedge removes <!--v:eval.summary.mid.medianHE.DROGUE|frac-->99.3%<!--/v--> of a mid-cap bag's daily variance (median); a BTC × beta short removes <!--v:eval.summary.mid.medianHE.BTC_BETA|frac-->49.1%<!--/v--> | REPRODUCIBLE + MODELED | `results/eval.json` → `summary.mid.medianHE`; perp legs = spot + tracking noise from `index_basis` | `npx tsx scripts/eval.ts --seed 2 --bags 100 --windows 5-8` |
| All 5 pre-registered targets met | REPRODUCIBLE | `results/eval.json` → `targets`; targets committed before the final run (`eval/PREREGISTRATION.md`, see git log) | same |
| The effect vanishes when dates are scrambled (negative control) | REPRODUCIBLE | `summary.*.medianHE.NEG_CONTROL` < 0 | same |
| <!--v:census.coverage.withTrustedPerp|int-->275<!--/v--> of CMC's top <!--v:census.universe|int-->400<!--/v--> have a trusted perp; <!--v:census.coverage.capacity.2.coins|int-->27<!--/v--> can take a $1M short at 1% of OI | REPRODUCIBLE | `results/census.json` → `coverage` | `npm run census` |
| <!--v:census.openInterest.cmcExcludedPct|pct-->25.4%<!--/v--> of perp OI on CMC's top 25 derivatives venues is in markets CMC excludes | REPRODUCIBLE | `results/census.json` → `openInterest` | `npm run census` |
| Each plan uses live CMC data when credits allow, and labels snapshot answers | VERIFIED-LIVE | Mode badge and notes on `/plan`; `mode` field in `/api/plan` | open `/plan` |
| Every number in a plan links to the call behind it (endpoint, params, credits, SHA-256 of the response) | VERIFIED-LIVE | Receipts drawer on `/plan`; `receipts` + `sources` in `/api/plan` | open `/plan`, click any underlined number |
| Funding is normalised across hourly and 8-hourly venues | REPRODUCIBLE | `src/engine/venues.ts` `FUNDING_INTERVAL_H`; test "normalises hourly Hyperliquid funding" | `npm test` |
| Worst week of the last year, unhedged vs hedged, per bag | MODELED | Spot history from `/v3/cryptocurrency/quotes/historical`; perps assumed to track spot; today's ratios applied to the past | `/plan` |
| Weekly funding income or cost per leg | MODELED | Today's `funding_rate` held for the horizon; CMC has no funding history | `/plan` |

## NOT-CLAIMED

- That the proxy basket beats a plain BTC × beta short on the median for coins without a perp. It doesn't (`summary.*.proxyOnly.medianHE`).
- That funding will stay where it is today.
- That a perp tracks spot through a crash. Basis can jump; the test models only ordinary tracking noise.
- Execution: Drogue plans the hedge and never places orders or touches funds.
- Exchange-specific margin, leverage and liquidation prices for the short itself.
