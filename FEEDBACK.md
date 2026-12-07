# CoinMarketCap API: what it made possible, and where it got in the way

Drogue was built on the Basic plan with one API key. It calls 10 endpoints, listed in the README. The figures below come from the snapshot of <!--v:meta.asOf|date-->2026-12-07<!--/v--> (`data/`), and you can reproduce every one of them with `npm run census`.

## What it made possible

- **Derivatives, liquidations and fees from one key, on the free plan.**
  - `/v5/cryptocurrency/derivatives/market-pairs/list/latest` gives every perp for a coin across venues: open interest, funding and basis.
  - `/v5/exchange/derivatives/list` gives each venue's rank and maker/taker fees.
  - `/v5/derivatives/liquidations/cryptocurrency/list/latest` gives rolling long/short liquidations.
  - Before this, a hedge planner meant stitching together a dozen exchange APIs with different symbols. Here it is one id space and one envelope.
  - The derivatives family answers on Basic, so the live demo keeps working after the hackathon plan ends.
- **`exclusions` and `outlier_detected` on every market pair.** CoinMarketCap's own judgement about a market is what Drogue's trust filter is built on. <!--v:census.openInterest.cmcExcludedPct|pct-->25.4%<!--/v--> of the <!--v:census.openInterest.totalUsd|usdB-->$91.5B<!--/v--> of perp open interest on the top 25 derivatives venues sits in markets CMC excludes from price or volume. Without that flag, a hedge planner would send people to them.
- **A year of daily history on Basic.** `/v3/cryptocurrency/quotes/historical` serves 365 daily closes at 1 credit per 100 points. That is enough for a walk-forward evaluation (8 windows) and for refitting hedge ratios during judging.
- **Ids everywhere.** `symbol=BTC` on `/v1/cryptocurrency/map` returns 14 coins. Working only in CMC ids removed a whole class of bugs.
- **`status.credit_count` on every response.** Every receipt in Drogue shows what its call cost, and the app keeps a credit reserve so the public demo never exhausts the key.

## Where it got in the way

Each item has a repro. Set `export CMC_PRO_API_KEY=...` first.

1. **`funding_rate` has no interval.** Hyperliquid reports funding per hour; Binance, OKX and Bybit report it per 8 hours. Both arrive in the same field, so a ranking of "highest funding" across venues is wrong by up to 8×.
   - In the snapshot, <!--v:census.funding.hourlyMarkets|int-->207<!--/v--> trusted markets settle hourly, and <!--v:census.funding.intervalAssumedMarkets|int-->362<!--/v--> sit on venues whose interval we could not confirm. Drogue uses a per-venue table and labels the assumed intervals.
   - *Ask:* `funding_interval_hours` and `next_funding_time` per market pair.
   - `curl -s -H "X-CMC_PRO_API_KEY: $CMC_PRO_API_KEY" "https://pro-api.coinmarketcap.com/v5/cryptocurrency/derivatives/market-pairs/list/latest?crypto_id=5426&limit=500"`
2. **Linear vs inverse is not stated.** `SOL/USD` on OKX or HTX is a coin-margined (inverse) contract; `SOL/USDT` is linear. Only the quote symbol hints at it, and `USD` is ambiguous across venues. Drogue drops USD-quoted pairs from hedge legs: <!--v:census.openInterest.dropReasons.4.usd|usdB-->$1.8B<!--/v--> of open interest that might be usable.
   - *Ask:* `contract_type` (`linear` | `inverse`) and `settlement_asset`.
3. **Open interest is never excluded.** `exclusions` covers `price` and `volume`, never `open_interest`. Markets with absurd OI pass unflagged. One example: <!--v:census.openInterest.absurd.0.venue|raw-->Echobit<!--/v--> <!--v:census.openInterest.absurd.0.pair|raw-->WIF/USDT<!--/v--> reports <!--v:census.openInterest.absurd.0.oiUsd|usdM-->$222M<!--/v--> of OI on <!--v:census.openInterest.absurd.0.vol24hUsd|usdM-->$9M<!--/v--> of 24-hour volume, with `exclusions: []`. Open interest from markets that pass CMC's own exclusions but fail a simple OI/volume check: <!--v:census.openInterest.dropReasons.3.usd|usdB-->$2.3B<!--/v-->.
   - *Ask:* an `open_interest` exclusion, or an outlier rule on OI/volume.
4. **A fee of 0 means "unknown".** `/v5/exchange/derivatives/list` reports `maker_fees: 0, taker_fees: 0` for Hyperliquid (its public taker fee is 0.045%) and for Bitfinex. A cost model can't tell a free venue from missing data. Drogue assumes 0.05% and labels it.
   - *Ask:* `null` when unknown.
5. **No history for derivatives.** Funding, open interest and liquidations are latest-only. A hedge's carry can't be backtested, and the "worst week" stress test can only use spot prices.
   - *Ask:* `/v5/cryptocurrency/derivatives/market-pairs/historical` (daily is enough).
6. **The error doesn't say which parameter is wrong.** `/v5/derivatives/liquidations/cryptocurrency/list/latest?limit=500` returns `400 / 4001 "Invalid parameter."` without naming `limit`, whose maximum is 250. The cap is in the OpenAPI schema but not in the error.
7. **Response shapes differ between sibling endpoints.**
   - Pairs from `/v5/exchange/derivatives/market-pairs/list/latest` have no `exchange` object (it lives on the parent); pairs from the per-crypto endpoint do.
   - `/v3/cryptocurrency/listings/latest` returns `tags` as slugs, while `/v3/cryptocurrency/quotes/latest` returns `{slug, name, category}` objects.
   - Both are easy to handle, but each costs a branch in every client.
8. **Sector tags are mixed with fund portfolios.** The `CATEGORY` tag group mixes sectors (`layer-1`, `memes`) with VC portfolios (`a16z-portfolio`, `ftx-bankruptcy-estate`), so finding a coin's sector peers takes a hand-written filter.
   - *Ask:* a `SECTOR` group.
9. **The keyless tier ran out quickly.** From one development IP, `/public-api/...` started returning `1022 "limit for anonymous access"` after a few dozen calls. Drogue uses keyed calls and treats keyless as a fallback only.
