/**
 * A receipt is the evidence behind a number: which CoinMarketCap endpoint answered,
 * with which parameters, what it cost in credits, and the SHA-256 of the exact bytes
 * that came back. The API key never appears in a receipt.
 */
export type Tier = "keyed" | "keyless" | "snapshot";

export interface Receipt {
  /** First 12 hex chars of `sha256`; stable for identical response bodies. */
  id: string;
  endpoint: string;
  params: Record<string, string>;
  tier: Tier;
  httpStatus: number;
  creditCount: number;
  /** Served from Drogue's cache: the credits were charged once, when it was first fetched. */
  cached?: boolean;
  /** When this process received the bytes (or when the snapshot was taken). */
  fetchedAt: string;
  /** `status.timestamp` reported by CoinMarketCap. */
  cmcTimestamp?: string;
  sha256: string;
  /** A short excerpt of `data`, so a reader can see the real response shape. */
  sample?: string;
  /** Reproduce the call yourself. Keyed calls read the key from $CMC_PRO_API_KEY. */
  curl: string;
}

export const API_ROOT = "https://pro-api.coinmarketcap.com";

export function buildQuery(params: Record<string, string | number | boolean | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(params).sort()) {
    const v = params[k];
    if (v === undefined) continue;
    out[k] = String(v);
  }
  return out;
}

export function buildUrl(path: string, query: Record<string, string>, keyless: boolean): string {
  const qs = new URLSearchParams(query).toString();
  return `${API_ROOT}${keyless ? "/public-api" : ""}${path}${qs ? `?${qs}` : ""}`;
}

export function curlFor(url: string, keyless: boolean): string {
  return keyless
    ? `curl -s "${url}"`
    : `curl -s -H "X-CMC_PRO_API_KEY: $CMC_PRO_API_KEY" "${url}"`;
}

export function excerpt(data: unknown, max = 1200): string {
  let first: unknown = data;
  if (Array.isArray(data)) first = data.slice(0, 1);
  else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const arrKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (arrKey) first = { ...obj, [arrKey]: (obj[arrKey] as unknown[]).slice(0, 1) };
  }
  const s = JSON.stringify(first);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** Keep the first receipt for each id, in order. */
export function dedupeReceipts(list: Receipt[]): Receipt[] {
  const seen = new Set<string>();
  const out: Receipt[] = [];
  for (const r of list) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

/** Credits actually charged by these receipts (cached answers cost nothing again). */
export function chargedCredits(list: Receipt[]): number {
  return list.reduce((s, r) => s + (r.cached ? 0 : r.creditCount), 0);
}
