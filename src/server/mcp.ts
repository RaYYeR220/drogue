import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import census from "../../results/census.json";
import { coverage } from "./coverage-service";
import { planHedge } from "./plan-service";

const usd = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const pct = (x: number | null, digits = 4) => (x === null ? "n/a" : `${(x * 100).toFixed(digits)}%`);

const holding = z.object({
  symbol: z.string().optional().describe("Ticker, e.g. SOL. Collisions resolve to the highest CoinMarketCap rank."),
  id: z.number().int().optional().describe("CoinMarketCap id, e.g. 5426 for Solana. Wins over symbol."),
  amount: z.number().positive().describe("Units held"),
});

/** Drogue's tools for agents. Every answer carries the CoinMarketCap receipts behind its numbers. */
export function createMcpServer(client = "local"): McpServer {
  const server = new McpServer({ name: "drogue", version: "1.0.0" });

  server.registerTool(
    "plan_hedge",
    {
      title: "Plan a perp hedge for a spot bag",
      description:
        "Turn spot crypto holdings into a perpetual-futures hedge: per coin a route (DIRECT own perp, PROXY basket of liquid perps, NAKED, CASH), venue legs sized at <=1% of trusted open interest, weekly funding cost or income, fees, squeeze risk from liquidations, and the bag's worst week with and without the hedge. Uses live CoinMarketCap data when credits allow, otherwise a dated snapshot (labelled).",
      inputSchema: {
        holdings: z.array(holding).min(1).max(25),
        venues: z.array(z.string()).optional().describe("Venue slugs you trade on, e.g. ['binance','hyperliquid']"),
        horizon_days: z.number().int().min(1).max(30).optional(),
      },
    },
    async ({ holdings, venues, horizon_days }) => {
      const r = await planHedge({ holdings, venues, horizonDays: horizon_days }, client);
      const p = r.plan;
      const lines = [
        `Mode: ${r.mode} (as of ${r.asOf}). Bag ${usd(p.valueUsd)}; short ${usd(p.filledUsd)} of ${usd(p.hedgedNotionalUsd)} wanted.`,
        ...p.holdings.map((h) => `- ${h.symbol} ${usd(h.valueUsd)}: ${h.route.kind} — ${h.route.reason}`),
        "Shorts:",
        ...p.instruments.flatMap((i) => [
          `- ${i.symbol} ${usd(i.notionalUsd)} (squeeze: ${i.squeeze.level}; ${i.squeeze.reasons.join("; ")})`,
          ...i.legs.map((l) => `    ${l.venue} ${l.pair}: ${usd(l.notionalUsd)} = ${l.qty.toPrecision(5)} ${l.baseSymbol}, funding ${pct(l.fundingPer8h)}/8h${l.intervalAssumed ? " (interval assumed)" : ""}, ${l.carryUsd >= 0 ? "earns" : "costs"} ${usd(Math.abs(l.carryUsd))}/${p.horizonDays}d`),
          ...(i.uncoveredUsd > 0.01 ? [`    uncovered: ${usd(i.uncoveredUsd)}`] : []),
        ]),
        `Funding over ${p.horizonDays}d: ${p.carryUsd >= 0 ? "+" : "-"}${usd(Math.abs(p.carryUsd))}; fees ${usd(p.feesUsd)}. Unhedgeable: ${usd(p.nakedValueUsd)}.`,
        p.risk.worstWeek
          ? `Worst week in the last ${p.risk.days} days (${p.risk.worstWeek.start} → ${p.risk.worstWeek.end}): ${usd(p.risk.worstWeek.unhedgedUsd)} unhedged vs ${usd(p.risk.worstWeek.hedgedUsd)} with today's hedge (perps assumed to track spot).`
          : "Not enough shared history for a stress read.",
        ...r.notes,
        `Receipts: ${r.receipts.map((x) => `${x.endpoint} [${x.id}]`).join(", ")}`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );

  server.registerTool(
    "perp_coverage",
    {
      title: "Perp markets for one coin",
      description:
        "Every perpetual market CoinMarketCap tracks for a coin, which ones Drogue trusts (not excluded by CMC, top-15 venue, OI in line with volume) and why the rest are dropped, with OI, funding normalised to 8h and capacity at 1% of OI. Optionally split a short of notional_usd across venues.",
      inputSchema: {
        symbol: z.string().optional(),
        id: z.number().int().optional(),
        notional_usd: z.number().positive().optional(),
        venues: z.array(z.string()).optional(),
      },
    },
    async ({ symbol, id, notional_usd, venues }) => {
      const c = await coverage({ symbol, id, notionalUsd: notional_usd, venues }, client);
      const trusted = c.markets.filter((m) => m.trusted);
      const text = [
        `${c.coin.name} (${c.coin.symbol}, CMC #${c.coin.rank}) — ${c.mode}, ${c.asOf}`,
        `${c.markets.length} perp markets; ${trusted.length} trusted; trusted OI ${usd(c.trustedOiUsd)}; capacity ${usd(c.capacityUsd)}.`,
        ...trusted.slice(0, 12).map((m) => `- ${m.venue} ${m.pair}: OI ${usd(m.oiUsd)}, funding ${pct(m.fundingPer8h)}/8h${m.intervalAssumed ? " (interval assumed)" : ""}`),
        ...(c.legs ? ["Split:", ...c.legs.map((l) => `- ${l.venue}: ${usd(l.notionalUsd)}`), ...(c.uncoveredUsd ? [`uncovered ${usd(c.uncoveredUsd)}`] : [])] : []),
      ].join("\n");
      return { content: [{ type: "text", text }], structuredContent: c as unknown as Record<string, unknown> };
    },
  );

  server.registerTool(
    "perp_census",
    {
      title: "How much of the market can be hedged with perps",
      description: "Coverage of CoinMarketCap's top 400 by trusted perp markets, capacity at $10k/$100k/$1M, open interest CMC itself excludes, funding sign, and how many perp-less coins a liquid basket can stand in for.",
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: "text",
          text: `As of ${census.asOf}: ${census.coverage.withTrustedPerp}/${census.universe} coins have a trusted perp (${census.coverage.pct}%, ${census.coverage.mcapPct}% of market cap). At 1% of OI: ${census.coverage.capacity.map((c) => `${usd(c.usd)} → ${c.coins} coins`).join(", ")}. ${census.openInterest.cmcExcludedPct}% of ${usd(census.openInterest.totalUsd)} perp OI on ${census.openInterest.venues} top venues sits in markets CMC excludes. Shorts are paid on ${census.funding.shortsPaidPct}% of trusted markets.`,
        },
      ],
      structuredContent: census as unknown as Record<string, unknown>,
    }),
  );

  return server;
}
