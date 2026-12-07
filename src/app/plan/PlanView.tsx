"use client";

import type { ReactNode } from "react";
import { compactUsd, funding, pct, qty, usd, usdSigned } from "@/lib/format";
import type { PlanPayload } from "./types";
import s from "./plan.module.css";

const KIND_LABEL: Record<string, string> = { DIRECT: "Own perp", PROXY: "Proxy basket", NAKED: "Can't hedge", CASH: "Cash" };

function Num({ children, receipt, onReceipt, title }: { children: ReactNode; receipt?: string | null; onReceipt: (id: string) => void; title?: string }) {
  if (!receipt) return <span className={s.num}>{children}</span>;
  return (
    <button type="button" className={s.numLink} title={title ?? "Open the CoinMarketCap call behind this number"} onClick={() => onReceipt(receipt)}>
      {children}
    </button>
  );
}

export function PlanView({ data, onReceipt }: { data: PlanPayload; onReceipt: (id: string) => void }) {
  const p = data.plan;
  const w = p.risk.worstWeek;
  const net = p.carryUsd - p.feesUsd;
  return (
    <div className={s.result}>
      <div className={s.modeLine}>
        <span className={data.mode === "live" ? s.live : s.snap}>{data.mode === "live" ? "Live" : "Snapshot"}</span>
        <span>
          CoinMarketCap data as of {new Date(data.asOf).toUTCString().replace(" GMT", " UTC")}
          {data.credits ? ` · ${data.credits.used} credits` : ""}
        </span>
      </div>
      {data.notes.map((n) => (
        <p key={n} className={s.note}>
          {n}
        </p>
      ))}

      <dl className={s.summary}>
        <div>
          <dt>Bag</dt>
          <dd>{usd(p.valueUsd)}</dd>
        </div>
        <div>
          <dt>Short</dt>
          <dd>{usd(p.filledUsd)}</dd>
        </div>
        <div>
          <dt>Funding, {p.horizonDays} days</dt>
          <dd className={p.carryUsd >= 0 ? s.pos : s.negv}>{usdSigned(p.carryUsd)}</dd>
        </div>
        <div>
          <dt>Fees in and out</dt>
          <dd>{usd(p.feesUsd, p.feesUsd < 10 ? 2 : 0)}</dd>
        </div>
        <div>
          <dt>Can&apos;t be hedged</dt>
          <dd>{usd(p.nakedValueUsd + p.uncoveredUsd)}</dd>
        </div>
      </dl>
      <p className={s.netLine}>
        {net >= 0 ? `Over ${p.horizonDays} days the hedge pays you about ${usdSigned(net)} after fees at today's funding.` : `Over ${p.horizonDays} days the hedge costs about ${usd(-net, 2)} after funding.`}
      </p>

      {w && (
        <section className={s.stress} aria-label="Worst week">
          <h3 className={s.h3}>Your bag&apos;s worst week of the last year</h3>
          <p className={s.stressDates}>
            {w.start} → {w.end}, with today&apos;s hedge ratios
          </p>
          <div className={s.stressBars}>
            <div>
              <span className={s.stressLabel}>As is</span>
              <span className={s.stressValue}>{usd(w.unhedgedUsd)}</span>
              <span className={s.bar} style={{ width: "100%" }} />
            </div>
            <div>
              <span className={s.stressLabel}>Hedged</span>
              <span className={s.stressValue}>{usd(w.hedgedUsd)}</span>
              <span className={`${s.bar} ${s.barAccent}`} style={{ width: `${Math.max(1, Math.min(100, (Math.abs(w.hedgedUsd) / Math.max(1, Math.abs(w.unhedgedUsd))) * 100))}%` }} />
            </div>
          </div>
          <p className={s.fine}>
            Daily swings of the bag over {p.risk.days} days: {pct(p.risk.dailyVolUnhedged)} → {pct(p.risk.dailyVolHedged)}. Perps are assumed to track spot here; the out-of-sample test with
            tracking noise is on <a href="/proof">Proof</a>.
          </p>
        </section>
      )}

      <section aria-label="Routes">
        <h3 className={s.h3}>Each coin, and what stands in for it</h3>
        <ul className={s.routes}>
          {p.holdings.map((h) => (
            <li key={h.id} className={s.route}>
              <span className={s.sym}>{h.symbol}</span>
              <Num receipt={data.sources.price[h.id]} onReceipt={onReceipt}>
                {usd(h.valueUsd)}
              </Num>
              <span className={`${s.pill} ${s[`k${h.route.kind}`]}`}>{KIND_LABEL[h.route.kind]}</span>
              <span className={s.reason}>
                {h.route.kind === "PROXY" ? (
                  <>
                    {h.route.weights.map((w2, i) => (
                      <span key={w2.id}>
                        {i > 0 && " + "}
                        <b>{w2.ratio.toFixed(2)}×{w2.symbol}</b>
                      </span>
                    ))}{" "}
                    explains{" "}
                    <Num receipt={data.sources.history[h.id]} onReceipt={onReceipt} title="Fitted on CoinMarketCap daily history">
                      {pct(h.route.validationR2, 0)}
                    </Num>{" "}
                    of its daily moves on held-back days
                  </>
                ) : (
                  h.route.reason
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Shorts">
        <h3 className={s.h3}>The shorts</h3>
        <div className={s.instruments}>
          {p.instruments.map((i) => (
            <article key={i.id} className={s.inst}>
              <header className={s.instHead}>
                <span className={s.sym}>{i.symbol}-PERP</span>
                <span className={s.instSize}>{usd(i.notionalUsd)}</span>
                <span className={`${s.squeeze} ${s[`sq${i.squeeze.level}`]}`}>
                  {i.squeeze.level === "calm" ? "No squeeze signs" : i.squeeze.level === "watch" ? "Watch" : i.squeeze.level === "hot" ? "Squeeze risk" : "No liquidation data"}
                </span>
              </header>
              {i.from.length > 1 || i.from[0]?.id !== i.id ? (
                <p className={s.from}>
                  for {i.from.map((f) => `${f.symbol} ${compactUsd(f.usd)}`).join(" · ")}
                </p>
              ) : null}
              <table className={s.legs}>
                <thead>
                  <tr>
                    <th>Venue</th>
                    <th>Short</th>
                    <th>Funding / 8h</th>
                    <th>{p.horizonDays}d</th>
                    <th>Of OI</th>
                  </tr>
                </thead>
                <tbody>
                  {i.legs.map((l) => (
                    <tr key={l.marketId}>
                      <td>
                        {l.venue} <span className={s.pair}>{l.pair}</span>
                      </td>
                      <td>
                        <Num receipt={data.sources.perps[i.id]} onReceipt={onReceipt}>
                          {qty(l.qty)} {l.baseSymbol}
                        </Num>
                      </td>
                      <td>
                        <Num receipt={data.sources.perps[i.id]} onReceipt={onReceipt}>
                          {funding(l.fundingPer8h)}
                        </Num>
                        {l.intervalH === 1 && <span className={s.flag} title="Venue settles hourly; normalised to 8 h"> 1h</span>}
                        {l.intervalAssumed && <span className={s.flag} title="Settlement interval not published; 8 h assumed"> ?</span>}
                      </td>
                      <td className={l.carryUsd >= 0 ? s.pos : s.negv}>{usdSigned(l.carryUsd)}</td>
                      <td>{pct(l.shareOfOi, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {i.uncoveredUsd > 0.01 && <p className={s.uncovered}>{usd(i.uncoveredUsd)} more than 1% of trusted open interest can take</p>}
              <p className={s.sqReason}>
                <Num receipt={data.sources.liquidations} onReceipt={onReceipt} title="CoinMarketCap rolling liquidations">
                  {i.squeeze.reasons.join(" · ")}
                </Num>
              </p>
            </article>
          ))}
        </div>
      </section>

      {p.warnings.length > 0 && (
        <ul className={s.warnings}>
          {p.warnings.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
