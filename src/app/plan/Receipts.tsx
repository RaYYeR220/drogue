"use client";

import { useEffect, useRef, useState } from "react";
import type { Receipt } from "@/cmc/receipt";
import { shortHash } from "@/lib/format";
import s from "./plan.module.css";

export function Receipts({ receipts, focus, onClose }: { receipts: Receipt[]; focus: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!focus) return;
    ref.current?.querySelector(`[data-receipt="${focus}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = (text: string, id: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1200);
  };

  return (
    <aside className={s.drawer} aria-label="Receipts" ref={ref}>
      <header className={s.drawerHead}>
        <h3 className={s.h3}>Receipts</h3>
        <p className={s.fine}>Every CoinMarketCap call behind this plan: endpoint, parameters, credits, and the SHA-256 of the exact response.</p>
        <button type="button" className={s.close} onClick={onClose} aria-label="Close receipts">
          ×
        </button>
      </header>
      <ol className={s.receiptList}>
        {receipts.map((r) => (
          <li key={r.id} data-receipt={r.id} className={`${s.receipt} ${focus === r.id ? s.receiptFocus : ""}`}>
            <div className={s.receiptTop}>
              <span className={`${s.tier} ${s[`tier_${r.tier}`]}`}>{r.tier === "keyed" ? "live" : r.tier === "keyless" ? "live · keyless" : "snapshot"}</span>
              <code className={s.endpoint}>{r.endpoint}</code>
            </div>
            <dl className={s.receiptMeta}>
              <dt>params</dt>
              <dd>
                <code>{Object.entries(r.params).map(([k, v]) => `${k}=${v.length > 60 ? `${v.slice(0, 60)}…` : v}`).join("&") || "—"}</code>
              </dd>
              <dt>credits</dt>
              <dd>{r.cached ? `${r.creditCount} (cached, not charged again)` : r.creditCount}</dd>
              <dt>CMC time</dt>
              <dd>{r.cmcTimestamp ?? r.fetchedAt}</dd>
              <dt>sha256</dt>
              <dd>
                <code title={r.sha256}>{shortHash(r.sha256)}</code>
              </dd>
            </dl>
            {r.sample && (
              <details className={s.sample}>
                <summary>Response excerpt</summary>
                <pre>{r.sample}</pre>
              </details>
            )}
            <button type="button" className={s.copy} onClick={() => copy(r.curl, r.id)}>
              {copied === r.id ? "Copied" : "Copy curl"}
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}
