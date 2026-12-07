# Evaluation pre-registration

Written before the final run. The final run uses bag seed **2** on test windows **5–8**; nothing about the estimator changes after this file is committed.

## Protocol
- Data: CoinMarketCap daily closes (`/v3/cryptocurrency/quotes/historical`, 365 days to 2026-12-07) and the derivatives snapshot of 2026-12-07 (`data/`).
- Bags: 100 per type: majors (CMC rank 1–30), mid (31–150), tail (151–420). Each bag holds 4–8 coins with Dirichlet(1) weights, $25,000 in total.
- Walk-forward: every hedge is fitted on the 120 days before its 30-day test window. There are eight windows; windows 1–4 were used to look at the estimator (pilot: `results/eval-pilot.json`, seed 1) and windows 5–8 are held out for the reported numbers.
- The estimator was **not** tuned. On windows 1–4, alternatives (one instrument, two instruments with a 0.03 gain bar, 10× ridge, a 240-day fit) all scored within ±0.01 mean HE of the default. We kept the default.
- Strategies:
  - NONE;
  - BTC_1TO1: short BTC for the whole bag;
  - BTC_BETA: short BTC × the bag's fitted beta;
  - DROGUE: per-holding route;
  - NEG_CONTROL: Drogue's weights on instrument returns shifted by 15 days.
- Metric: hedge effectiveness HE = 1 − Var(hedged daily returns) / Var(unhedged) per bag × window. Harm = HE < 0, meaning the hedge added variance.
- Modelled, not measured: a DIRECT leg is the coin's spot return plus daily tracking noise. The noise sd is max(0.05%, 2 × the median |index_basis| that CoinMarketCap reports across the coin's trusted perp markets). Funding is not charged inside HE (CoinMarketCap has no funding history). Perp availability is as of 2026-12-07 and is applied to past windows.

## Targets
1. Whole bags: DROGUE median HE > BTC_BETA median HE, in each of the three bag types.
2. Whole bags: DROGUE harm rate ≤ BTC_BETA harm rate, in each bag type.
3. NEG_CONTROL median HE < 0, in each bag type. The effect must vanish when time is scrambled.
4. Holdings without a usable perp, pooled across bag types: DROGUE harm rate < BTC_BETA harm rate.
5. Holdings without a usable perp, pooled: DROGUE mean HE > BTC_BETA mean HE.

## Not claimed
- That the proxy basket beats a plain BTC-beta hedge on the median for perp-less coins. On windows 1–4 it did not: in mid bags it scored 0.05 against 0.18.

## Changelog after registration
- 2026-12-07 19:00 CET. This was a product correctness fix, not a change to the proxy estimator: hedge legs now use only linear, stablecoin-margined perps, and USD-quoted (mostly coin-margined, inverse) contracts were dropped. Fees CoinMarketCap reports as 0 are assumed to be 0.05% taker. The final run was redone on the same seed and windows. Every target still passes. Changes:
  - tail median HE: DROGUE 0.875 → 0.865;
  - target 4 (DROGUE vs BTC_BETA): 0.0997 vs 0.2664 → 0.1017 vs 0.2573;
  - target 5 (DROGUE vs BTC_BETA): 0.1222 vs 0.1133 → 0.1304 vs 0.1287.
- 2026-12-07 19:45 CET. A code review found that the forward selection in `routeHolding` depended on candidate order: from the second instrument on, a later candidate had to beat the running leader by the gain bar. It now scores every candidate, takes the best, and adds it only if it clears the bar. Everything was re-run. Changes:
  - median HE: no change in any bag type;
  - target 4: 0.1017 → 0.1032 vs 0.2573;
  - target 5: 0.1304 → 0.1306 vs 0.1287;
  - census proxy counts: no change;
  - every target still passes.
- Clarifications (no change to results):
  - The proxy's reported R² is measured on the last 30 days of each fit window. Those days are held back from the weights but used to choose the basket, so the figure is optimistic. The UI now says "on held-back days" instead of "out of sample". The walk-forward test above is the out-of-sample measure.
  - The coin universe and which coins have a perp come from the 2026-12-07 snapshot, so the test has survivorship bias: coins that died during the year are absent.
