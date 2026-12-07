# Drogue

**Hold the bag. Short its shadow.** Paste the coins you won't sell. Drogue shorts each one on the perpetual that tracks it best: sized, placed on a venue, costed per week. Every number traces back to the CoinMarketCap call that produced it.

- Live app: https://drogue-two.vercel.app (no sign-up, no wallet, no key)
- Demo video: https://youtu.be/VVCQcfztDoE
- Track: Markets and Trading Tools · Build with CMC: API Hackathon, Round 2

On held-out data, shorting BTC against a mid-cap alt bag removed <!--v:eval.summary.mid.medianHE.BTC_BETA|frac-->49.1%<!--/v--> of its daily swings. Drogue's per-coin hedge removed <!--v:eval.summary.mid.medianHE.DROGUE|frac-->99.3%<!--/v-->. The bag's median worst week fell from <!--v:eval.summary.mid.medianWorst7.NONE|frac-->-11.7%<!--/v--> unhedged and <!--v:eval.summary.mid.medianWorst7.BTC_BETA|frac-->-7.9%<!--/v--> with the BTC short to <!--v:eval.summary.mid.medianWorst7.DROGUE|frac-->-1.0%<!--/v-->. ([Proof](#proof))

## Why

People hold coins they can't or won't sell: vesting tokens, a tax lot, a position they believe in. When the market turns, the usual advice is "short some BTC against it". That hedges the part of the bag that moves with BTC. It misses everything else, and on a tail bag it made things worse in <!--v:eval.summary.tail.harmRate.BTC_1TO1|frac-->17.3%<!--/v--> of test windows.

Most coins have their own perpetual somewhere. Finding the right one, on a venue you can trust and at a size it can absorb, takes CoinMarketCap's derivatives data:

- <!--v:census.coverage.withTrustedPerp|int-->275<!--/v--> of the top <!--v:census.universe|int-->400<!--/v--> coins have a trusted perp.
- At 1% of open interest, only <!--v:census.coverage.capacity.1.coins|int-->124<!--/v--> of them can take a $100k short, and only <!--v:census.coverage.capacity.2.coins|int-->27<!--/v--> can take $1M.
- <!--v:census.openInterest.cmcExcludedPct|pct-->25.4%<!--/v--> of the perp open interest reported on the top 25 derivatives venues sits in markets CoinMarketCap itself excludes from price or volume.

## What it does

For each holding, Drogue picks a route:

| Route | When | Hedge |
|---|---|---|
| **Own perp** | the coin's trusted perps can absorb at least half the position at ≤1% of their open interest | short the coin's perp, 1:1 |
| **Proxy basket** | no usable perp, and up to 3 liquid perps explain at least 15% of its daily moves on held-back days (the walk-forward test below is the out-of-sample check) | short the basket, non-negative ridge weights |
| **Can't hedge** | nothing liquid tracks it | nothing; it says so and the value is counted as unhedgeable |
| **Cash** | stablecoins | nothing |

Then for every instrument it:

- **places the short.** Venues are filtered on CoinMarketCap's own judgement: rank ≤ 15, no `exclusions`, no `outlier_detected`, OI in line with volume, linear stablecoin-margined contracts only. They are scored by funding paid to the short minus round-trip taker fees, and every leg is capped at 1% of that market's open interest.
- **normalises funding.** Hyperliquid settles hourly, most venues every 8 hours, and CoinMarketCap reports both in one field. Rates are shown per 8 hours and per week as income or cost. Unknown intervals are flagged.
- **reads squeeze risk.** It uses rolling short and long liquidations and open-interest-weighted funding.
- **stress-tests the bag.** It shows the bag's worst week of the last year, with and without today's hedge.
- **watches the hedge.** "Watch this hedge" freezes today's legs into the link. Open it later and the plan says which shorts drifted more than 10% from what the bag now needs (and by how many coins), where funding flipped sign, and which routes changed. No account and no database: it is all in the URL.
- **keeps receipts for every number.** Each receipt records the endpoint, the parameters, the credits spent and the SHA-256 of the exact response, plus a `curl` to reproduce it.

It runs on the Basic plan. A plan costs about 10 credits. Live answers are cached and rate-limited, and below a 2,000-credit reserve the app answers from a dated snapshot and says so on screen.

## CoinMarketCap endpoints used

| Endpoint | Used for |
|---|---|
| `/v5/cryptocurrency/derivatives/market-pairs/list/latest` | every perp for a held coin: OI, funding, basis, exclusions (live, per plan) |
| `/v5/exchange/derivatives/market-pairs/list/latest` | every perp on the top 25 venues (snapshot, census) |
| `/v5/exchange/derivatives/list` | venue rank, maker/taker fees, liquidity score |
| `/v5/derivatives/liquidations/cryptocurrency/list/latest` | rolling long/short liquidations per coin (squeeze read) |
| `/v5/derivatives/liquidations/quotes/latest` | market-wide liquidations |
| `/v3/cryptocurrency/quotes/latest` | live prices for the bag |
| `/v3/cryptocurrency/listings/latest` | top-500 universe, tags, stablecoin flags |
| `/v3/cryptocurrency/quotes/historical` | 365 daily closes per coin: proxy fits, stress test, evaluation |
| `/v1/key/info` | credit balance for the live-budget reserve |

A real call and its response: every plan in the app has a **Receipts** drawer. `data/receipts.json` holds the snapshot's receipts, and `tests/fixtures/` holds raw responses. For example:

```bash
curl -s -H "X-CMC_PRO_API_KEY: $CMC_PRO_API_KEY" \
  "https://pro-api.coinmarketcap.com/v5/cryptocurrency/derivatives/market-pairs/list/latest?category=perpetual&crypto_id=5426&limit=500"
```

```json
{"market_pair_symbol":"SOL/USDT","category":"perpetual","outlier_detected":false,"exclusions":[],
 "exchange":{"exchange_id":270,"exchange_name":"Binance"},
 "exchange_reported_quotes":[{"price":60.25,"open_interest":578388891.1,"index_basis":0.000469,"funding_rate":0.00000413}]}
```

What the API made possible, and where it got in the way: [FEEDBACK.md](FEEDBACK.md).

## Proof

`eval/PREREGISTRATION.md` was committed before the final run. Every target is checked mechanically in `results/eval.json`.

The test covers <!--v:eval.design.bagsPerType|int-->100<!--/v--> random bags per type, 4 to 8 coins each with random weights. It is walk-forward: hedges are fitted on 120 days, and the reported numbers are scored on 30-day windows the estimator never saw.

| Median share of daily variance removed | Short BTC 1:1 | Short BTC × beta | Drogue |
|---|---|---|---|
| Majors (#1–30) | <!--v:eval.summary.majors.medianHE.BTC_1TO1|frac-->66.9%<!--/v--> | <!--v:eval.summary.majors.medianHE.BTC_BETA|frac-->68.4%<!--/v--> | **<!--v:eval.summary.majors.medianHE.DROGUE|frac-->99.9%<!--/v-->** |
| Mid caps (#31–150) | <!--v:eval.summary.mid.medianHE.BTC_1TO1|frac-->48.3%<!--/v--> | <!--v:eval.summary.mid.medianHE.BTC_BETA|frac-->49.1%<!--/v--> | **<!--v:eval.summary.mid.medianHE.DROGUE|frac-->99.3%<!--/v-->** |
| Tail (#151–420) | <!--v:eval.summary.tail.medianHE.BTC_1TO1|frac-->28.1%<!--/v--> | <!--v:eval.summary.tail.medianHE.BTC_BETA|frac-->30.3%<!--/v--> | **<!--v:eval.summary.tail.medianHE.DROGUE|frac-->86.5%<!--/v-->** |

- **Negative control.** The same hedge applied to returns shifted 15 days removes nothing (median <!--v:eval.summary.mid.medianHE.NEG_CONTROL|frac-->-84.6%<!--/v--> for mid caps). The effect is real, not an artefact.
- **Coins with no usable perp.** The proxy basket is not better than a BTC × beta short on the median, and we don't claim it is. It refuses more often: the hedge added variance in <!--v:eval.targets.3.values.DROGUE|frac-->10.3%<!--/v--> of these cases for Drogue and in <!--v:eval.targets.3.values.BTC_BETA|frac-->25.7%<!--/v--> for the beta short.
- **Honest limits.**
  - A perp leg is modelled as spot plus tracking noise sized from CMC's `index_basis`.
  - Funding is not inside the variance numbers, because CMC has no funding history.
  - Perp availability and the coin universe come from the snapshot date, so coins that died during the year are not in the test.
  - The data is one year, in a bear market.

## Run it

```bash
npm install
cp .env.example .env.local        # add CMC_PRO_API_KEY (the free Basic plan works)
npm run dev                       # http://localhost:3000
npm test                          # unit + service tests
npx tsx bin/drogue.ts plan SOL:220 LINK:900 NEXO:2000 USDC:3000
CMC_DISK_CACHE=.cache/cmc npm run snapshot -- --confirm   # refresh data/ (~1.6k credits)
npm run census && npm run eval -- --seed 2 --bags 100 --windows 5-8 && npm run render
```

| Env | Purpose |
|---|---|
| `CMC_PRO_API_KEY` | CoinMarketCap Pro API key. Without it, everything runs on the snapshot. |
| `CMC_DISK_CACHE` | optional directory that caches raw responses for scripts |
| `TRUSTED_PROXY` | set to `1` only behind your own proxy, so per-client limits read `x-forwarded-for` |

MCP: `/api/mcp` (Streamable HTTP) or `npx tsx bin/drogue-mcp.ts` (stdio). Tools: `plan_hedge`, `perp_coverage`, `perp_census`.

## Layout

```
src/cmc       client (receipts, cache, 429 backoff), endpoint wrappers, normalisers
src/engine    pure maths: trust filter, funding normalisation, venue split, NNLS-ridge proxies, plan, stress, squeeze
src/server    snapshot loader, plan and coverage services, live-budget limits, MCP server
src/app       landing, /plan, /census, /proof, /api-docs, API routes
scripts       snapshot, census, eval, render (docs numbers come from results/*.json)
data          dated CoinMarketCap snapshot   results   census + evaluation output
```

MIT licence.
