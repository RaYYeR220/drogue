"use client";

import type { Drift } from "@/lib/watch";
import { funding, usd } from "@/lib/format";
import s from "./plan.module.css";

export function WatchPanel({ drift }: { drift: Drift }) {
  const moved = drift.instruments.filter((i) => i.action !== "in range");
  const since = new Date(drift.since);
  const days = Math.max(0, Math.round((Date.now() - since.getTime()) / 86_400_000));
  return (
    <section className={s.watch} aria-label="Since you opened this hedge">
      <h3 className={s.h3}>
        Since you opened this hedge <span className={s.watchWhen}>{since.toISOString().slice(0, 10)} · {days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}</span>
      </h3>
      {moved.length === 0 && drift.flips.length === 0 && drift.routeChanges.length === 0 ? (
        <p className={s.fine}>Every short is within 10% of what today&apos;s plan wants, funding hasn&apos;t flipped, and no route changed. Nothing to do.</p>
      ) : (
        <ul className={s.watchList}>
          {moved.map((i) => (
            <li key={i.id}>
              <b>{i.symbol}</b> short is worth {usd(i.heldUsd)}, today&apos;s plan wants {usd(i.wantUsd)}: {i.action}.
            </li>
          ))}
          {drift.flips.map((f) => (
            <li key={f.symbol + f.venue}>
              <b>{f.symbol}</b> funding on {f.venue} flipped from {funding(f.then)} to {funding(f.now)} per 8 h: the short {f.now < 0 ? "now pays" : "now earns"}.
            </li>
          ))}
          {drift.routeChanges.map((r) => (
            <li key={r.symbol}>
              <b>{r.symbol}</b> route changed from {r.then.toLowerCase()} to {r.now.toLowerCase()}.
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
