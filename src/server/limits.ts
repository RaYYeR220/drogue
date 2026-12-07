/**
 * Guards on the live CoinMarketCap path of a public demo. Over any limit, a request is
 * answered from the dated snapshot (and says so) instead of spending more credits.
 * Counters are per server instance; the monthly credit reserve in plan-service is the hard floor.
 */
export const LIMITS = {
  /** Live plans one client may request per minute. */
  perClientPerMinute: 6,
  /** Credits this instance may spend on live calls per hour. */
  creditsPerHour: 250,
  /** Live per-coin derivatives calls in one plan (holdings + proxy instruments). */
  liveCallsPerPlan: 14,
};

const clients = new Map<string, number[]>();
let hourStart = Date.now();
let hourCredits = 0;

/** Keep the live path inside the Basic plan during judging; below this, answers come from the snapshot. */
export const CREDIT_RESERVE = 2_000;

/**
 * Client identity for rate limiting. On Vercel, `x-vercel-forwarded-for` is set by the platform and
 * cannot be forged by the caller. Proxy headers are trusted only when TRUSTED_PROXY=1 says a proxy we
 * run sets them; otherwise every caller shares one key. The hourly credit budget caps spending either way.
 */
export function clientKey(request: Request): string {
  const vercel = request.headers.get("x-vercel-forwarded-for");
  if (process.env.VERCEL && vercel) return vercel.split(",")[0].trim();
  if (process.env.TRUSTED_PROXY === "1") {
    const hops = request.headers.get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean) ?? [];
    return hops[hops.length - 1] ?? request.headers.get("x-real-ip")?.trim() ?? "shared";
  }
  return "shared";
}

const MAX_CLIENTS = 10_000;

/**
 * Returns a reason when this client or this instance is over its live budget. Otherwise returns null,
 * records the hit and reserves the worst case in the same synchronous step, so concurrent requests
 * cannot all pass the check before any of them has reserved. The caller must settle the reservation.
 */
export function liveBudgetDenied(client: string, now = Date.now()): string | null {
  if (now - hourStart > 3_600_000) {
    hourStart = now;
    hourCredits = 0;
  }
  if (hourCredits + worstCaseCredits() > LIMITS.creditsPerHour) return "the live CoinMarketCap budget for this hour is spent";
  const hits = (clients.get(client) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= LIMITS.perClientPerMinute) return "too many live plans from this client in the last minute";
  hits.push(now);
  clients.set(client, hits);
  hourCredits += worstCaseCredits();
  if (clients.size > MAX_CLIENTS / 2) {
    for (const [k, v] of clients) if (!v.some((t) => now - t < 60_000)) clients.delete(k);
  }
  // Hard cap: drop the oldest-inserted clients first.
  for (const k of clients.keys()) {
    if (clients.size <= MAX_CLIENTS) break;
    clients.delete(k);
  }
  return null;
}

/** Most credits one live plan can spend: venues, quotes, liquidations, plus the per-coin perp calls. */
export function worstCaseCredits(): number {
  return 3 + LIMITS.liveCallsPerPlan;
}

/** Hold the worst case before the calls, so concurrent requests can't all slip under the cap. */
export function reserveCredits(n: number): void {
  hourCredits += n;
}

/** Release what a reservation didn't use. */
export function settleCredits(reserved: number, spent: number): void {
  hourCredits += spent - reserved;
}

export function resetLimits(): void {
  clients.clear();
  hourCredits = 0;
  hourStart = Date.now();
}
