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

export function clientKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "local").trim();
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
  if (clients.size > 5_000) clients.clear();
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
