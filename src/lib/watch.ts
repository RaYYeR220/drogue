import type { HedgePlan } from "@/engine/plan";

/** A hedge as it was opened: enough to tell later how far it has drifted. Lives in the URL (`w=`). */
export interface Watched {
  /** ISO time the hedge was saved. */
  t: string;
  /** Legs: instrument id, symbol, venue slug, market id, base quantity, funding per 8 h at the time. */
  legs: Array<[number, string, string, number, number, number | null]>;
  /** Route kind per holding id at the time. */
  routes: Array<[number, string]>;
}

export function snapshotHedge(plan: HedgePlan, now = new Date()): Watched {
  return {
    t: now.toISOString(),
    legs: plan.instruments.flatMap((i) => i.legs.map((l) => [i.id, i.symbol, l.venueSlug, l.marketId, +l.qty.toPrecision(6), l.fundingPer8h] as Watched["legs"][number])),
    routes: plan.holdings.map((h) => [h.id, h.route.kind]),
  };
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

export function encodeWatch(w: Watched): string {
  return b64(JSON.stringify(w));
}

const KINDS = new Set(["DIRECT", "PROXY", "NAKED", "CASH"]);
const TOKEN = /^[A-Za-z0-9._-]{1,24}$/;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Parse a `w=` link strictly: anything malformed is dropped, never trusted. */
export function decodeWatch(s: string | null | undefined): Watched | null {
  if (!s || s.length > 4000) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(unb64(s));
  } catch {
    return null;
  }
  const w = raw as Partial<Watched>;
  if (typeof w?.t !== "string" || !Number.isFinite(Date.parse(w.t)) || !Array.isArray(w.legs) || !Array.isArray(w.routes)) return null;
  const legs = w.legs
    .filter(
      (l): l is Watched["legs"][number] =>
        Array.isArray(l) &&
        l.length === 6 &&
        num(l[0]) &&
        typeof l[1] === "string" &&
        TOKEN.test(l[1]) &&
        typeof l[2] === "string" &&
        TOKEN.test(l[2]) &&
        num(l[3]) &&
        num(l[4]) &&
        l[4] >= 0 &&
        l[4] < 1e15 &&
        (l[5] === null || num(l[5])),
    )
    .slice(0, 100);
  const routes = w.routes.filter((r): r is Watched["routes"][number] => Array.isArray(r) && r.length === 2 && num(r[0]) && KINDS.has(r[1] as string)).slice(0, 25);
  return { t: new Date(w.t).toISOString(), legs, routes };
}

export interface Drift {
  since: string;
  /** Per instrument: what is short now vs what today's plan wants. */
  instruments: Array<{ id: number; symbol: string; heldQty: number; heldUsd: number; wantUsd: number; drift: number; action: string }>;
  /** Legs whose funding changed sign (the short went from earning to paying, or back). */
  flips: Array<{ symbol: string; venue: string; then: number; now: number }>;
  /** Holdings whose route kind changed (e.g. a perp got listed). */
  routeChanges: Array<{ symbol: string; then: string; now: string }>;
}

/** Compare a saved hedge with today's plan for the same bag. */
export function compareHedge(w: Watched, plan: HedgePlan, threshold = 0.1): Drift {
  const byInst = new Map<number, { symbol: string; qty: number }>();
  for (const [id, symbol, , , qty] of w.legs) {
    const cur = byInst.get(id) ?? { symbol, qty: 0 };
    cur.qty += qty;
    byInst.set(id, cur);
  }
  const instruments: Drift["instruments"] = [];
  const ids = new Set([...byInst.keys(), ...plan.instruments.map((i) => i.id)]);
  for (const id of ids) {
    const held = byInst.get(id);
    const now = plan.instruments.find((i) => i.id === id);
    const price = now?.legs[0]?.price ?? 0;
    const heldQty = held?.qty ?? 0;
    const heldUsd = heldQty * price;
    const wantUsd = now?.notionalUsd ?? 0;
    const drift = wantUsd > 0 ? heldUsd / wantUsd - 1 : heldQty > 0 ? Infinity : 0;
    const symbol = now?.symbol ?? held?.symbol ?? String(id);
    let action = "in range";
    if (!now && heldQty > 0) action = `close the ${symbol} short: today's plan no longer uses it`;
    else if (heldQty === 0 && wantUsd > 0) action = `open a ${symbol} short of about $${Math.round(wantUsd).toLocaleString("en-US")}`;
    else if (Math.abs(drift) > threshold && price > 0) {
      const diffQty = Math.abs(wantUsd - heldUsd) / price;
      action = `${heldUsd < wantUsd ? "add" : "cut"} about ${diffQty.toPrecision(3)} ${symbol} (${drift > 0 ? "+" : ""}${Math.round(drift * 100)}% vs target)`;
    }
    instruments.push({ id, symbol, heldQty, heldUsd, wantUsd, drift, action });
  }
  const flips: Drift["flips"] = [];
  for (const [id, symbol, venue, marketId, , then] of w.legs) {
    const leg = plan.instruments.find((i) => i.id === id)?.legs.find((l) => l.marketId === marketId);
    if (leg && then !== null && leg.fundingPer8h !== null && Math.sign(then) !== Math.sign(leg.fundingPer8h) && Math.sign(leg.fundingPer8h) !== 0) {
      // Names shown come from today's plan, not from the link.
      flips.push({ symbol: leg.baseSymbol || symbol, venue: leg.venueSlug || venue, then, now: leg.fundingPer8h });
    }
  }
  const routeChanges: Drift["routeChanges"] = [];
  for (const [id, kind] of w.routes) {
    const h = plan.holdings.find((x) => x.id === id);
    if (h && h.route.kind !== kind) routeChanges.push({ symbol: h.symbol, then: kind, now: h.route.kind });
  }
  return { since: w.t, instruments: instruments.sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift)), flips, routeChanges };
}
