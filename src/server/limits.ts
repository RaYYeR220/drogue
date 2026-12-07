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
 * Client identity for rate limiting. On Vercel, `x-vercel-forwarded-for` is set by the platform
 * and cannot be forged by the caller; elsewhere use the right-most hop our own proxy appended.
 */
export function clientKey(request: Request): string {
  const vercel = request.headers.get("x-vercel-forwarded-for");
  if (vercel) return vercel.split(",")[0].trim();
  const real = request.headers.get("x-real-ip");
  if (real) return real.trim();
  const hops = request.headers.get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean) ?? [];
  return hops[hops.length - 1] ?? "local";
}

/** Returns a reason when this client or this instance is over its live budget, else null (and records the hit). */
export function liveBudgetDenied(client: string, now = Date.now()): string | null {
  if (now - hourStart > 3_600_000) {
    hourStart = now;
    hourCredits = 0;
  }
  if (hourCredits >= LIMITS.creditsPerHour) return "the live CoinMarketCap budget for this hour is spent";
  const hits = (clients.get(client) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= LIMITS.perClientPerMinute) return "too many live plans from this client in the last minute";
  hits.push(now);
  clients.set(client, hits);
  if (clients.size > 5_000) {
    for (const [k, v] of clients) if (!v.some((t) => now - t < 60_000)) clients.delete(k);
  }
  return null;
}

export function spendCredits(n: number): void {
  hourCredits += n;
}

export function resetLimits(): void {
  clients.clear();
  hourCredits = 0;
  hourStart = Date.now();
}
