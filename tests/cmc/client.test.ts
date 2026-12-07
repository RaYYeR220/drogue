import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cmcGet, CmcError, clearMemoryCache } from "@/cmc/client";

const KEY = "test-key-123";

function okBody(data: unknown, credits = 1) {
  return JSON.stringify({
    status: { timestamp: "2026-12-07T17:00:00.000Z", error_code: 0, error_message: null, elapsed: 5, credit_count: credits },
    data,
  });
}

function mockFetch(responses: Array<{ status: number; body: string }>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const noSleep = async () => {};

afterEach(() => clearMemoryCache());

describe("cmcGet", () => {
  it("sends the key as a header and never puts it in the receipt", async () => {
    const { fn, calls } = mockFetch([{ status: 200, body: okBody({ a: 1 }) }]);
    const { data, receipt } = await cmcGet<{ a: number }>("/v1/key/info", { x: 1 }, { fetchImpl: fn, apiKey: KEY, cacheDir: null });
    expect(data.a).toBe(1);
    expect(calls[0].url).toBe("https://pro-api.coinmarketcap.com/v1/key/info?x=1");
    expect(calls[0].headers["X-CMC_PRO_API_KEY"]).toBe(KEY);
    expect(JSON.stringify(receipt)).not.toContain(KEY);
    expect(receipt.tier).toBe("keyed");
    expect(receipt.creditCount).toBe(1);
    expect(receipt.cmcTimestamp).toBe("2026-12-07T17:00:00.000Z");
    expect(receipt.curl).toContain("$CMC_PRO_API_KEY");
  });

  it("hashes the raw body (sha256) and derives a stable id from it", async () => {
    const body = okBody({ b: 2 });
    const { fn } = mockFetch([{ status: 200, body }]);
    const { receipt } = await cmcGet("/v1/x", {}, { fetchImpl: fn, apiKey: KEY, cacheDir: null });
    const { createHash } = await import("node:crypto");
    const h = createHash("sha256").update(body).digest("hex");
    expect(receipt.sha256).toBe(h);
    expect(receipt.id).toBe(h.slice(0, 12));
  });

  it("keyless calls use /public-api and send no key header", async () => {
    const { fn, calls } = mockFetch([{ status: 200, body: okBody([]) }]);
    const { receipt } = await cmcGet("/v1/cryptocurrency/map", { limit: 5 }, { fetchImpl: fn, keyless: true, apiKey: KEY, cacheDir: null });
    expect(calls[0].url).toBe("https://pro-api.coinmarketcap.com/public-api/v1/cryptocurrency/map?limit=5");
    expect(calls[0].headers["X-CMC_PRO_API_KEY"]).toBeUndefined();
    expect(receipt.tier).toBe("keyless");
    expect(receipt.curl).not.toContain("CMC_PRO_API_KEY");
  });

  it("retries 429 with backoff and then succeeds", async () => {
    const { fn, calls } = mockFetch([
      { status: 429, body: "{}" },
      { status: 429, body: "{}" },
      { status: 200, body: okBody({ ok: true }) },
    ]);
    const { data } = await cmcGet<{ ok: boolean }>("/v1/y", {}, { fetchImpl: fn, apiKey: KEY, cacheDir: null, sleep: noSleep });
    expect(data.ok).toBe(true);
    expect(calls.length).toBe(3);
  });

  it("throws CmcError(429) after exhausting retries", async () => {
    const { fn } = mockFetch([{ status: 429, body: "{}" }]);
    await expect(cmcGet("/v1/y", {}, { fetchImpl: fn, apiKey: KEY, cacheDir: null, sleep: noSleep })).rejects.toMatchObject({ code: 429 });
  });

  it("maps a CMC error_code (1006 plan) to CmcError", async () => {
    const body = JSON.stringify({ status: { error_code: 1006, error_message: "Your API Key subscription plan doesn't support this endpoint.", credit_count: 0 } });
    const { fn } = mockFetch([{ status: 403, body }]);
    const err = await cmcGet("/v5/cryptocurrency/ohlcv/historical", { id: 1 }, { fetchImpl: fn, apiKey: KEY, cacheDir: null }).catch((e) => e);
    expect(err).toBeInstanceOf(CmcError);
    expect(err.code).toBe(1006);
    expect(err.httpStatus).toBe(403);
  });

  it("serves a repeat call from the memory cache without fetching", async () => {
    const { fn, calls } = mockFetch([{ status: 200, body: okBody({ c: 3 }) }]);
    const a = await cmcGet("/v1/z", { q: "1" }, { fetchImpl: fn, apiKey: KEY, cacheDir: null, ttlSec: 60 });
    const b = await cmcGet("/v1/z", { q: "1" }, { fetchImpl: fn, apiKey: KEY, cacheDir: null, ttlSec: 60 });
    expect(calls.length).toBe(1);
    expect(b.receipt.id).toBe(a.receipt.id);
    // A cached answer is not charged twice.
    const { chargedCredits } = await import("@/cmc/receipt");
    expect(a.receipt.cached).toBe(false);
    expect(b.receipt.cached).toBe(true);
    expect(chargedCredits([a.receipt, b.receipt])).toBe(1);
  });

  it("serves a repeat call from the disk cache across memory resets", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cmc-"));
    const { fn, calls } = mockFetch([{ status: 200, body: okBody({ d: 4 }) }]);
    const a = await cmcGet("/v1/w", {}, { fetchImpl: fn, apiKey: KEY, cacheDir: dir });
    clearMemoryCache();
    const b = await cmcGet<{ d: number }>("/v1/w", {}, { fetchImpl: fn, apiKey: KEY, cacheDir: dir });
    expect(calls.length).toBe(1);
    expect(b.data.d).toBe(4);
    expect(b.receipt.id).toBe(a.receipt.id);
  });

  it("refuses a keyed call without a key", async () => {
    const { fn } = mockFetch([{ status: 200, body: okBody({}) }]);
    await expect(cmcGet("/v1/k", {}, { fetchImpl: fn, apiKey: "", cacheDir: null })).rejects.toBeInstanceOf(CmcError);
  });
});
