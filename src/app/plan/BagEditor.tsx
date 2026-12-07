"use client";

import { useEffect, useRef, useState } from "react";
import { SAMPLE_BAGS, type BagRow } from "@/lib/bag";
import type { CoinHit } from "./types";
import s from "./plan.module.css";

export function BagEditor({ rows, onChange }: { rows: BagRow[]; onChange: (rows: BagRow[]) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CoinHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const amountRefs = useRef<Array<HTMLInputElement | null>>([]);
  const focusLast = useRef(false);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((d: { results: CoinHit[] }) => {
          setHits(d.results);
          setActive(0);
          setOpen(true);
        })
        .catch(() => {});
    }, 120);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  useEffect(() => {
    if (focusLast.current) {
      amountRefs.current[rows.length - 1]?.focus();
      amountRefs.current[rows.length - 1]?.select();
      focusLast.current = false;
    }
  }, [rows.length]);

  const add = (c: CoinHit) => {
    setQ("");
    setOpen(false);
    if (rows.some((r) => r.id === c.id)) return;
    focusLast.current = true;
    onChange([...rows, { id: c.id, symbol: c.symbol, name: c.name, amount: c.isStable ? 1000 : Number((1000 / Math.max(c.priceUsd, 1e-9)).toPrecision(2)) }]);
  };

  return (
    <div className={s.bag}>
      <div className={s.bagHead}>
        <h2 className={s.h2}>Your bag</h2>
        <div className={s.samples}>
          {SAMPLE_BAGS.map((b) => (
            <button key={b.name} type="button" className={s.chip} title={b.note} onClick={() => onChange(b.rows)}>
              {b.name}
            </button>
          ))}
        </div>
      </div>

      <ul className={s.rows}>
        {rows.map((r, i) => (
          <li key={`${r.id ?? r.symbol}-${i}`} className={s.row}>
            <span className={s.sym}>{r.symbol}</span>
            <span className={s.name}>{r.name ?? ""}</span>
            <input
              ref={(el) => {
                amountRefs.current[i] = el;
              }}
              className={s.amount}
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              aria-label={`${r.symbol} amount`}
              value={Number.isFinite(r.amount) ? r.amount : ""}
              onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) } : x)))}
            />
            <button type="button" className={s.remove} aria-label={`Remove ${r.symbol}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </li>
        ))}
      </ul>

      <div className={s.search}>
        <input
          className={s.searchInput}
          placeholder={rows.length ? "Add another coin" : "Add a coin: SOL, LINK, 5426…"}
          value={q}
          aria-label="Search CoinMarketCap top 500"
          aria-expanded={open}
          aria-controls="coin-hits"
          role="combobox"
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => hits.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || !hits.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              add(hits[active]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {open && hits.length > 0 && (
          <ul id="coin-hits" role="listbox" className={s.hits}>
            {hits.map((h, i) => (
              <li
                key={h.id}
                role="option"
                aria-selected={i === active}
                className={`${s.hit} ${i === active ? s.hitActive : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(h);
                }}
              >
                <span className={s.sym}>{h.symbol}</span>
                <span className={s.name}>{h.name}</span>
                <span className={s.rank}>#{h.rank}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
