import { describe, expect, it } from "vitest";
import { PlanInputError, planHedge, searchCoins } from "@/server/plan-service";

const bag = {
  holdings: [
    { symbol: "SOL", amount: 220 },
    { symbol: "LINK", amount: 900 },
    { symbol: "NEXO", amount: 2000 },
    { symbol: "USDC", amount: 3000 },
  ],
  snapshot: true,
};

describe("planHedge input", () => {
  it.each([
    [{ holdings: [] }, /at least one/],
    [{ holdings: [{ symbol: "SOL", amount: 0 }] }, /greater than 0|positive|too small/i],
    [{ holdings: [{ symbol: "SOL", amount: Number.NaN }] }, /number|finite/i],
    [{ holdings: [{ amount: 3 }] }, /id or a symbol/],
    [{ holdings: Array.from({ length: 26 }, () => ({ symbol: "SOL", amount: 1 })) }, /at most 25/],
    [{ holdings: [{ symbol: "NOTACOIN123", amount: 1 }] }, /not in the CoinMarketCap top 500/],
    [{ holdings: [{ symbol: "SOL", amount: 1e300 }] }, /less than or equal|too big|1000000000000000/i],
  ])("rejects %j", async (input, msg) => {
    const err = await planHedge(input).catch((e) => e);
    expect(err).toBeInstanceOf(PlanInputError);
    expect(err.message).toMatch(msg);
  });
});

describe("planHedge on the snapshot", () => {
  it("labels the mode and the snapshot date on every answer", async () => {
    const r = await planHedge(bag);
    expect(r.mode).toBe("snapshot");
    expect(r.asOf).toBe(r.snapshotAsOf);
    expect(r.notes.join(" ")).toMatch(/snapshot/i);
  });

  it("routes each holding and backs every instrument with receipts that exist", async () => {
    const r = await planHedge(bag);
    const kinds = Object.fromEntries(r.plan.holdings.map((h) => [h.symbol, h.route.kind]));
    expect(kinds).toMatchObject({ SOL: "DIRECT", LINK: "DIRECT", NEXO: "PROXY", USDC: "CASH" });
    const ids = new Set(r.receipts.map((x) => x.id));
    for (const i of r.plan.instruments) {
      expect(ids.has(r.sources.perps[i.id])).toBe(true);
      expect(ids.has(r.sources.history[i.id])).toBe(true);
    }
    expect(ids.has(r.sources.venues!)).toBe(true);
    expect(JSON.stringify(r)).not.toContain(process.env.CMC_PRO_API_KEY || "never-present");
  });

  it("merges duplicate holdings and resolves symbol collisions to the top-ranked coin", async () => {
    const r = await planHedge({ holdings: [{ symbol: "btc", amount: 0.1 }, { id: 1, amount: 0.2 }], snapshot: true });
    expect(r.plan.holdings).toHaveLength(1);
    expect(r.plan.holdings[0].id).toBe(1);
    expect(r.plan.holdings[0].amount).toBeCloseTo(0.3, 10);
  });

  it("restricts venues to the ones the user trades on", async () => {
    const r = await planHedge({ ...bag, venues: ["hyperliquid"] });
    const venues = new Set(r.plan.instruments.flatMap((i) => i.legs.map((l) => l.venueSlug)));
    expect([...venues]).toEqual(["hyperliquid"]);
  });
});

describe("searchCoins", () => {
  it("puts the exact top-ranked symbol first", () => {
    expect(searchCoins("btc")[0].id).toBe(1);
    expect(searchCoins("sol")[0].symbol).toBe("SOL");
  });
});

describe("live budget guard", () => {
  it("answers from the snapshot once a client exceeds its per-minute live budget", async () => {
    const { liveBudgetDenied, resetLimits, LIMITS } = await import("@/server/limits");
    resetLimits();
    for (let i = 0; i < LIMITS.perClientPerMinute; i++) expect(liveBudgetDenied("1.2.3.4", 1_000)).toBeNull();
    expect(liveBudgetDenied("1.2.3.4", 1_000)).toMatch(/too many live plans/);
    expect(liveBudgetDenied("5.6.7.8", 1_000)).toBeNull();
    resetLimits();
  });
});

describe("decodeBag", () => {
  it("drops non-finite and absurd amounts from a shared link", async () => {
    const { decodeBag } = await import("@/lib/bag");
    expect(decodeBag("BTC:1e999,SOL:2,ETH:-1,LINK:abc")).toEqual([{ symbol: "SOL", amount: 2 }]);
  });
});

describe("credit reservation", () => {
  it("reserves inside the budget check, so the hourly cap holds under concurrency", async () => {
    const { liveBudgetDenied, resetLimits, settleCredits, worstCaseCredits, LIMITS } = await import("@/server/limits");
    resetLimits();
    const passes = Array.from({ length: 40 }, (_, i) => liveBudgetDenied(`client-${i}`, 1_000)).filter((x) => x === null).length;
    expect(passes).toBe(Math.floor(LIMITS.creditsPerHour / worstCaseCredits()));
    // Settling an unused reservation frees the budget again.
    for (let i = 0; i < passes; i++) settleCredits(worstCaseCredits(), 0);
    expect(liveBudgetDenied("late-client", 1_000)).toBeNull();
    resetLimits();
  });
});
