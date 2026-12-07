import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildQuery, buildUrl, curlFor, excerpt, type Receipt } from "./receipt";

export class CmcError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly httpStatus: number,
    public readonly endpoint: string,
  ) {
    super(message);
    this.name = "CmcError";
  }
}

export interface CmcOptions {
  /** Call the keyless `/public-api` root (no key, 0 credits, IP rate pool). */
  keyless?: boolean;
  /** In-memory cache lifetime. 0 disables. Default 60 s. */
  ttlSec?: number;
  /** Directory for a persistent cache (scripts, local dev). `null` disables. */
  cacheDir?: string | null;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Max 429 retries before giving up. */
  retries?: number;
}

interface Envelope<T> {
  status?: {
    timestamp?: string;
    error_code?: number | string;
    error_message?: string | null;
    elapsed?: number;
    credit_count?: number;
  };
  data: T;
}

interface Cached {
  body: string;
  httpStatus: number;
  fetchedAt: string;
  expires: number;
}

const memory = new Map<string, Cached>();

export function clearMemoryCache(): void {
  memory.clear();
}

function defaultCacheDir(): string | null {
  return process.env.CMC_DISK_CACHE ? path.resolve(process.env.CMC_DISK_CACHE) : null;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The only place Drogue talks to CoinMarketCap. Every call returns the parsed `data`
 * plus a receipt built from the exact response bytes.
 */
export async function cmcGet<T>(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined> = {},
  opts: CmcOptions = {},
): Promise<{ data: T; receipt: Receipt }> {
  const keyless = opts.keyless ?? false;
  const query = buildQuery(params);
  const url = buildUrl(endpoint, query, keyless);
  const ttl = (opts.ttlSec ?? 60) * 1000;
  const cacheDir = opts.cacheDir === undefined ? defaultCacheDir() : opts.cacheDir;
  const cacheKey = createHash("sha1").update(url).digest("hex");

  let hit = memory.get(cacheKey);
  if (hit && hit.expires < Date.now()) {
    memory.delete(cacheKey);
    hit = undefined;
  }
  if (!hit && cacheDir) {
    const file = path.join(cacheDir, `${cacheKey}.json`);
    if (existsSync(file)) {
      const c = JSON.parse(readFileSync(file, "utf8")) as Cached;
      hit = { ...c, expires: Date.now() + ttl };
    }
  }

  let body: string;
  let httpStatus: number;
  let fetchedAt: string;
  if (hit) {
    ({ body, httpStatus, fetchedAt } = hit);
  } else {
    const apiKey = opts.apiKey ?? process.env.CMC_PRO_API_KEY ?? "";
    if (!keyless && !apiKey) throw new CmcError(401, "CMC_PRO_API_KEY is not set", 0, endpoint);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!keyless) headers["X-CMC_PRO_API_KEY"] = apiKey;
    const doFetch = opts.fetchImpl ?? fetch;
    const sleep = opts.sleep ?? realSleep;
    const retries = opts.retries ?? 3;
    let attempt = 0;
    for (;;) {
      const res = await doFetch(url, { headers });
      if (res.status === 429 && attempt < retries - 1) {
        attempt++;
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      if (res.status === 429) throw new CmcError(429, "rate limited by CoinMarketCap", 429, endpoint);
      body = await res.text();
      httpStatus = res.status;
      fetchedAt = new Date().toISOString();
      break;
    }
  }

  let env: Envelope<T>;
  try {
    env = JSON.parse(body) as Envelope<T>;
  } catch {
    throw new CmcError(httpStatus, `non-JSON response (${httpStatus})`, httpStatus, endpoint);
  }
  const code = Number(env.status?.error_code ?? 0);
  if (code !== 0 || httpStatus >= 400) {
    throw new CmcError(code || httpStatus, env.status?.error_message ?? `HTTP ${httpStatus}`, httpStatus, endpoint);
  }

  if (!hit) {
    const entry: Cached = { body, httpStatus, fetchedAt, expires: Date.now() + ttl };
    if (ttl > 0) memory.set(cacheKey, entry);
    if (cacheDir) {
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(path.join(cacheDir, `${cacheKey}.json`), JSON.stringify(entry));
    }
  }

  const sha256 = createHash("sha256").update(body).digest("hex");
  const receipt: Receipt = {
    id: sha256.slice(0, 12),
    endpoint,
    params: query,
    tier: keyless ? "keyless" : "keyed",
    httpStatus,
    creditCount: Number(env.status?.credit_count ?? 0),
    cached: Boolean(hit),
    fetchedAt,
    cmcTimestamp: env.status?.timestamp,
    sha256,
    sample: excerpt(env.data),
    curl: curlFor(url, keyless),
  };
  return { data: env.data, receipt };
}
