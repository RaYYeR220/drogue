import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  normalizeHistorical,
  normalizeLiquidations,
  normalizeListings,
  normalizePerps,
  normalizeVenues,
  sectorTags,
} from "@/cmc/normalize";

const fx = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "..", "fixtures", `${name}.json`), "utf8")).data;

describe("normalizePerps", () => {
  it("reads every SOL perpetual with USD open interest and raw funding", () => {
    const m = normalizePerps(fx("deriv_sol"));
    expect(m).toHaveLength(153);
    const binance = m.find((x) => x.venue === "Binance" && x.pair === "SOL/USDT")!;
    expect(binance.oiUsd).toBeCloseTo(578388891.1, 0);
    expect(binance.fundingRate).toBeCloseTo(4.13e-6, 12);
    expect(binance.baseId).toBe(5426);
    expect(binance.exclusions).toEqual([]);
  });

  it("keeps CMC's own exclusions on suspicious markets", () => {
    const coincall = normalizePerps(fx("deriv_sol")).find((x) => x.venue === "Coincall")!;
    expect(coincall.exclusions).toEqual(["price", "volume"]);
  });

  it("fills the venue from the parent object on the per-exchange endpoint", () => {
    const m = normalizePerps(fx("hl_pairs"));
    expect(m.length).toBeGreaterThan(300);
    expect(m.every((x) => x.venue === "Hyperliquid" && x.venueId === 8112)).toBe(true);
    expect(m.find((x) => x.baseSymbol === "BTC")!.oiUsd).toBeGreaterThan(1e8);
  });
});

describe("normalizeVenues", () => {
  it("converts percent fees to fractions and keeps CMC rank", () => {
    const v = normalizeVenues(fx("deriv_exchanges"));
    const binance = v.find((x) => x.slug === "binance")!;
    expect(binance.makerFee).toBeCloseTo(0.0002, 10);
    expect(binance.takerFee).toBeCloseTo(0.0004, 10);
    expect(binance.rank).toBe(1);
    expect(v.find((x) => x.slug === "hyperliquid")!.rank).toBe(8);
  });
});

describe("normalizeLiquidations", () => {
  it("reads rolling long/short windows per coin", () => {
    const l = normalizeLiquidations(fx("liq_crypto"));
    const btc = l.find((x) => x.id === 1)!;
    expect(btc.long24h).toBeCloseTo(130922944.97, 0);
    expect(btc.short24h).toBeCloseTo(157287733.54, 0);
  });
});

describe("normalizeListings", () => {
  it("reads v3 listings (array quote) and string tags", () => {
    const c = normalizeListings(fx("listings_v3"));
    expect(c[0].id).toBe(1);
    expect(c[0].priceUsd).toBeGreaterThan(1000);
    expect(c[0].tags).toContain("layer-1");
  });

  it("reads v3 quotes (tag objects) as the same Coin shape", () => {
    const c = normalizeListings(fx("quotes_v3"));
    const sol = c.find((x) => x.id === 5426)!;
    expect(sol.tags).toContain("solana-ecosystem");
    expect(sol.isStable).toBe(false);
  });
});

describe("normalizeHistorical", () => {
  it("returns oldest-first daily closes per id", () => {
    const s = normalizeHistorical(fx("qh_multi"));
    expect(s.map((x) => x.id).sort()).toEqual([1027, 5426]);
    const sol = s.find((x) => x.id === 5426)!;
    expect(sol.t.length).toBe(10);
    expect(sol.t[0] < sol.t[9]).toBe(true);
    expect(sol.close.every((p) => p > 0)).toBe(true);
  });
});

describe("sectorTags", () => {
  it("drops fund portfolios and listing labels, keeps sectors", () => {
    expect(sectorTags(["memes", "a16z-portfolio", "binance-listing", "solana-ecosystem", "pow", "ai-big-data"])).toEqual([
      "memes",
      "solana-ecosystem",
      "ai-big-data",
    ]);
  });
});
