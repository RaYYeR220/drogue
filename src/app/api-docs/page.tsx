import type { Metadata } from "next";
import { ENDPOINTS } from "@/cmc/endpoints";
import s from "../doc.module.css";

export const metadata: Metadata = {
  title: "API and MCP · Drogue",
  description: "Drogue as a REST API, an MCP server for agents, and a CLI. Every response carries the CoinMarketCap receipts behind its numbers.",
};

const USED: Array<[keyof typeof ENDPOINTS, string]> = [
  ["perpsByCrypto", "Every perpetual market for a coin: open interest, funding, basis, CMC exclusions"],
  ["perpsByExchange", "Every perpetual on one venue (snapshot of the top-25 venues)"],
  ["derivVenues", "Venue rank, maker/taker fees, liquidity score"],
  ["liqByCrypto", "Rolling 1h/4h/24h long and short liquidations per coin (squeeze read)"],
  ["liqGlobal", "Market-wide liquidations"],
  ["quotes", "Live prices for the bag"],
  ["listings", "Top-500 universe, tags, stablecoin flags"],
  ["history", "365 daily closes per coin (proxy fits, stress test, evaluation)"],
  ["keyInfo", "Credit balance, for the live-budget reserve"],
];

export default function ApiDocs() {
  return (
    <main className={s.doc}>
      <p className={s.eyebrow}>API · MCP · CLI</p>
      <h1 className={s.h1}>Hedge plans for scripts and agents.</h1>
      <p className={s.lede}>
        The planner is one function behind three doors. Every answer says whether it used live CoinMarketCap data or the dated snapshot, and carries a receipt for each call: endpoint, parameters,
        credits, and the SHA-256 of the response.
      </p>

      <section className={s.section}>
        <h2 className={s.h2}>REST</h2>
        <pre className={s.code}>{`curl -s https://<host>/api/plan \\
  -H 'content-type: application/json' \\
  -d '{"holdings":[{"symbol":"SOL","amount":220},{"symbol":"NEXO","amount":2000}],
       "venues":["binance","hyperliquid"], "horizonDays": 7}'`}</pre>
        <table className={s.table}>
          <tbody>
            <tr>
              <td>
                <code>POST /api/plan</code>
              </td>
              <td>The hedge plan: routes, legs, funding, fees, squeeze reads, worst week, sources and receipts</td>
            </tr>
            <tr>
              <td>
                <code>GET /api/search?q=</code>
              </td>
              <td>Coins in the top 500 by symbol or name, ranked</td>
            </tr>
            <tr>
              <td>
                <code>GET /api/venues</code>
              </td>
              <td>The venues a plan may route to</td>
            </tr>
            <tr>
              <td>
                <code>GET /api/census</code>, <code>/api/eval</code>
              </td>
              <td>The census and the evaluation as JSON</td>
            </tr>
            <tr>
              <td>
                <code>GET /api/receipts/:id</code>
              </td>
              <td>A snapshot receipt by id</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>MCP</h2>
        <p>
          Streamable HTTP at <code>/api/mcp</code>, or stdio with <code>npx tsx bin/drogue-mcp.ts</code>. Tools: <code>plan_hedge</code>, <code>perp_coverage</code>, <code>perp_census</code>.
        </p>
        <pre className={s.code}>{`{
  "mcpServers": {
    "drogue": { "type": "http", "url": "https://<host>/api/mcp" }
  }
}`}</pre>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>CLI</h2>
        <pre className={s.code}>{`npx tsx bin/drogue.ts plan SOL:220 LINK:900 NEXO:2000 USDC:3000 --venues binance,hyperliquid
npx tsx bin/drogue.ts coverage SOL --size 50000`}</pre>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>CoinMarketCap endpoints behind it</h2>
        <table className={s.table}>
          <tbody>
            {USED.map(([k, what]) => (
              <tr key={k}>
                <td>
                  <code>{ENDPOINTS[k]}</code>
                </td>
                <td>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={s.muted}>
          Live calls stay inside the Basic plan: a plan spends about 10 credits, results are cached for minutes, each client gets a few live plans per minute, and below a 2,000-credit reserve every answer
          comes from the snapshot and says so.
        </p>
      </section>
    </main>
  );
}
