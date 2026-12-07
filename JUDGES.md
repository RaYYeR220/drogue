# Review Drogue in five minutes

No sign-up, key, wallet or install. Everything below runs in the browser.

1. **Open the planner:** https://drogue-two.vercel.app/plan. It loads with a sample bag already planned on live CoinMarketCap data. The badge at the top says **Live** (or **Snapshot**, with the reason, if the credit reserve is reached).
2. **Click any underlined number.** A price, a short size, a funding rate or an R² opens the **Receipts** drawer at the call behind it: endpoint, parameters, credits, CMC timestamp, the SHA-256 of the exact response, a response excerpt, and a `curl` to reproduce it.
3. **Change the bag.**
   - Type a coin (e.g. `PEPE`, `CRO`, `LEO`) and press **Hedge this bag**.
   - Coins without a usable perp get a proxy basket with its R² on held-back days, or an honest "Can't hedge".
   - Pick only the venues you trade on and watch the shorts move.
   - Press **Watch this hedge**, change an amount in the link (e.g. `5426:220` → `5426:300`) and reopen it: the plan says how many SOL to add.
4. **Read the proof:** https://drogue-two.vercel.app/proof. Pre-registered targets, all met, on held-out windows. The table shows Drogue against shorting BTC, plus a negative control that must fail and does. The limits are listed.
5. **Read the census:** https://drogue-two.vercel.app/census. How much of the top 400 can be hedged at $10k, $100k and $1M, and the <!--v:census.openInterest.cmcExcludedPct|pct-->25.4%<!--/v--> of perp open interest that CoinMarketCap itself excludes.
6. **Agents:** point any MCP client at `https://drogue-two.vercel.app/api/mcp` (tools `plan_hedge`, `perp_coverage`, `perp_census`), or:

```bash
curl -s https://drogue-two.vercel.app/api/plan -H 'content-type: application/json' \
  -d '{"holdings":[{"symbol":"SOL","amount":220},{"symbol":"NEXO","amount":2000}]}' | head -c 1200
```

## In the repo

- `src/engine/`: the maths. Pure functions, with tests in `tests/engine/`.
- `src/cmc/client.ts`: the only code that talks to CoinMarketCap. It builds receipts and never logs the key.
- `eval/PREREGISTRATION.md` → `results/eval.json`. Targets are checked by the script, not by hand.
- `CLAIMS.md`: every public claim tagged REPRODUCIBLE / VERIFIED-LIVE / MODELED / NOT-CLAIMED.
- `FEEDBACK.md`: what the API made possible and nine places it got in the way, each with a repro.
- `npm test` runs the whole suite. `npx tsx scripts/render-readme.ts --check` fails if any number in the docs drifts from `results/`.
