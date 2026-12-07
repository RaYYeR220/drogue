"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { decodeBag, encodeBag, SAMPLE_BAGS, toRequest, type BagRow } from "@/lib/bag";
import { compareHedge, decodeWatch, encodeWatch, snapshotHedge, type Watched } from "@/lib/watch";
import { BagEditor } from "./BagEditor";
import { PlanView } from "./PlanView";
import { Receipts } from "./Receipts";
import { WatchPanel } from "./WatchPanel";
import type { PlanPayload, VenueOption } from "./types";
import s from "./plan.module.css";

export function Planner() {
  const params = useSearchParams();
  const router = useRouter();
  const [rows, setRows] = useState<BagRow[]>(() => {
    const fromUrl = decodeBag(params.get("b"));
    return fromUrl.length ? fromUrl : SAMPLE_BAGS[0].rows;
  });
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [picked, setPicked] = useState<string[]>(() => params.get("v")?.split(",").filter(Boolean) ?? []);
  const [data, setData] = useState<PlanPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [watched] = useState<Watched | null>(() => decodeWatch(params.get("w")));
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/venues")
      .then((r) => r.json())
      .then((d: { venues: VenueOption[] }) => setVenues(d.venues))
      .catch(() => {});
  }, []);

  const run = useCallback(
    async (bag: BagRow[], venueSlugs: string[]) => {
      const holdings = toRequest(bag);
      if (!holdings.length) return;
      setBusy(true);
      setError(null);
      const q = new URLSearchParams({ b: encodeBag(bag) });
      if (venueSlugs.length) q.set("v", venueSlugs.join(","));
      router.replace(`/plan?${q.toString()}`, { scroll: false });
      try {
        const res = await fetch("/api/plan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ holdings, venues: venueSlugs }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        const payload = json as PlanPayload;
        setData(payload);
        // Fill in names and ids the server resolved, so the bag reads clearly and the URL pins exact coins.
        const pinned = bag.map((r) => {
          const h = payload.plan.holdings.find((x) => (r.id ? x.id === r.id : x.symbol.toUpperCase() === r.symbol.toUpperCase()));
          return h ? { ...r, id: h.id, symbol: h.symbol, name: h.name } : r;
        });
        setRows(pinned);
        // Re-write the link with CoinMarketCap ids, so a shared plan always means the same coins.
        const q2 = new URLSearchParams({ b: encodeBag(pinned) });
        if (venueSlugs.length) q2.set("v", venueSlugs.join(","));
        const w = new URLSearchParams(window.location.search).get("w");
        if (w) q2.set("w", w);
        router.replace(`/plan?${q2.toString()}`, { scroll: false });
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [router],
  );

  // Plan the bag in the URL (or the sample bag) on first load.
  useEffect(() => {
    void run(rows, picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openReceipt = (id: string) => {
    setReceipt(id);
    setDrawer(true);
  };

  // Freeze today's legs into the link; reopening it later compares them with a fresh plan.
  const watchThis = (d: PlanPayload) => {
    const q = new URLSearchParams(window.location.search);
    q.set("w", encodeWatch(snapshotHedge(d.plan)));
    const url = `${window.location.origin}/plan?${q.toString()}`;
    window.history.replaceState(null, "", url);
    void navigator.clipboard?.writeText(url);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const toggleVenue = (slug: string) => setPicked((p) => (p.includes(slug) ? p.filter((x) => x !== slug) : [...p, slug]));

  return (
    <div className={s.layout}>
      <section className={s.input} aria-label="Bag">
        <BagEditor rows={rows} onChange={setRows} />
        <fieldset className={s.venues}>
          <legend>Venues you trade on {picked.length ? `(${picked.length})` : "(all trusted)"}</legend>
          <div className={s.venueGrid}>
            {venues.map((v) => (
              <label key={v.slug} className={`${s.venue} ${picked.includes(v.slug) ? s.venueOn : ""}`}>
                <input type="checkbox" checked={picked.includes(v.slug)} onChange={() => toggleVenue(v.slug)} />
                {v.name}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="button" className={s.cta} disabled={busy || !rows.some((r) => r.amount > 0)} onClick={() => run(rows, picked)}>
          {busy ? "Asking CoinMarketCap…" : "Hedge this bag"}
        </button>
        {data && (
          <button type="button" className={s.secondary} onClick={() => setDrawer(true)}>
            {data.receipts.length} receipts
          </button>
        )}
        {data && (
          <button type="button" className={s.secondary} onClick={() => watchThis(data)}>
            {saved ? "Link copied: open it later to see the drift" : "Watch this hedge"}
          </button>
        )}
        {error && <p className={s.error}>{error}</p>}
      </section>

      <section className={s.output} aria-live="polite">
        {data && watched && <WatchPanel drift={compareHedge(watched, data.plan)} />}
        {data ? <PlanView data={data} onReceipt={openReceipt} /> : <p className={s.fine}>{busy ? "Planning…" : "Add coins and press Hedge this bag."}</p>}
      </section>

      {drawer && data && <Receipts receipts={data.receipts} focus={receipt} onClose={() => setDrawer(false)} />}
    </div>
  );
}
