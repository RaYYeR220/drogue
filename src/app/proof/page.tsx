import type { Metadata } from "next";
import Link from "next/link";
import evaluation from "../../../results/eval.json";
import s from "../doc.module.css";

export const metadata: Metadata = {
  title: "Proof · Drogue",
  description: "A pre-registered, walk-forward test of Drogue's hedges against shorting BTC, on a year of CoinMarketCap data.",
};

const STRATS = ["NONE", "BTC_1TO1", "BTC_BETA", "DROGUE", "NEG_CONTROL"] as const;
const LABEL: Record<string, string> = {
  NONE: "No hedge",
  BTC_1TO1: "Short BTC 1:1",
  BTC_BETA: "Short BTC × beta",
  DROGUE: "Drogue",
  NEG_CONTROL: "Drogue, dates scrambled",
};
const TYPES: Record<string, string> = { majors: "Majors (CMC #1–30)", mid: "Mid caps (#31–150)", tail: "Tail (#151–420)" };
const f = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function ProofPage() {
  const e = evaluation;
  const sum = e.summary as Record<string, { windows: number; medianHE: Record<string, number>; medianWorst7: Record<string, number>; harmRate: Record<string, number>; proxyOnly: { windows: number; medianShareOfBag: number; medianHE: Record<string, number>; meanHE: Record<string, number>; harmRate: Record<string, number> } }>;
  const mid = sum.mid;
  return (
    <main className={s.doc}>
      <p className={s.eyebrow}>Proof · pre-registered, walk-forward, held-out</p>
      <h1 className={s.h1}>
        Shorting BTC against an alt bag removes {f(mid.medianHE.BTC_BETA)} of its daily swings. Hedging each coin removes {f(mid.medianHE.DROGUE)}.
      </h1>
      <p className={s.lede}>
        {e.design.bagsPerType} random bags of each kind, {e.design.holdings}, on CoinMarketCap daily closes. Every hedge is fitted on the {e.design.fitDays} days before a {e.design.testDays}-day test window and
        judged only on that window. The targets were committed before the final run; the numbers here are the held-out windows {e.design.windowsUsed} ({e.windows[0].testFrom} → {e.windows[e.windows.length - 1].testTo}).
      </p>

      <section className={s.section}>
        <h2 className={s.h2}>Pre-registered targets</h2>
        <ul className={s.targets}>
          {e.targets.map((t) => (
            <li key={t.id} className={t.pass ? s.pass : s.fail}>
              <span className={s.mark}>{t.pass ? "Met" : "Missed"}</span> {t.text}
              {"values" in t && t.values ? (
                <span className={s.muted}>
                  {" "}
                  (Drogue {(t.values as Record<string, number>).DROGUE.toFixed(3)} vs BTC × beta {(t.values as Record<string, number>).BTC_BETA.toFixed(3)})
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Share of daily variance removed (median, held-out windows)</h2>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Bags</th>
              {STRATS.map((k) => (
                <th key={k}>{LABEL[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(sum).map(([t, v]) => (
              <tr key={t}>
                <td>{TYPES[t]}</td>
                {STRATS.map((k) => (
                  <td key={k} className={k === "DROGUE" ? s.strong : undefined}>
                    {f(v.medianHE[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className={s.h3}>Median worst 7 days inside a test window</h3>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Bags</th>
              {STRATS.slice(0, 4).map((k) => (
                <th key={k}>{LABEL[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(sum).map(([t, v]) => (
              <tr key={t}>
                <td>{TYPES[t]}</td>
                {STRATS.slice(0, 4).map((k) => (
                  <td key={k} className={k === "DROGUE" ? s.strong : undefined}>
                    {f(v.medianWorst7[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className={s.h3}>How often the hedge made the bag riskier</h3>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Bags</th>
              <th>Short BTC 1:1</th>
              <th>Short BTC × beta</th>
              <th>Drogue</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(sum).map(([t, v]) => (
              <tr key={t}>
                <td>{TYPES[t]}</td>
                <td>{f(v.harmRate.BTC_1TO1)}</td>
                <td>{f(v.harmRate.BTC_BETA)}</td>
                <td className={s.strong}>{f(v.harmRate.DROGUE)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>The hard part: coins with no usable perp</h2>
        <p>
          Here a proxy basket has to stand in. It is no better than a plain BTC × beta short on the median, and we do not claim it is. What it does is refuse: when nothing liquid tracks a coin, Drogue leaves it
          unhedged and says so, while a beta short goes ahead anyway and adds risk.
        </p>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Bags</th>
              <th>Windows</th>
              <th>Median HE: Drogue / BTC × beta</th>
              <th>Mean HE: Drogue / BTC × beta</th>
              <th>Made it riskier: Drogue / BTC × beta</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(sum).map(([t, v]) => (
              <tr key={t}>
                <td>{TYPES[t]}</td>
                <td>{v.proxyOnly.windows}</td>
                <td>
                  {f(v.proxyOnly.medianHE.DROGUE)} / {f(v.proxyOnly.medianHE.BTC_BETA)}
                </td>
                <td>
                  {f(v.proxyOnly.meanHE.DROGUE)} / {f(v.proxyOnly.meanHE.BTC_BETA)}
                </td>
                <td>
                  {f(v.proxyOnly.harmRate.DROGUE)} / {f(v.proxyOnly.harmRate.BTC_BETA)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>What this test does not show</h2>
        <ul className={s.limits}>
          <li>A perp leg is modelled as the coin&apos;s spot return plus tracking noise sized from the <code>index_basis</code> CoinMarketCap reports. Real basis can jump in a crash.</li>
          <li>Funding is not charged inside the variance numbers: CoinMarketCap has no funding history. The planner shows today&apos;s funding as weekly cost or income instead.</li>
          <li>
            Which coins have a perp, and the coin universe itself (today&apos;s top 420 with a full year of history), come from the {e.asOf.slice(0, 10)} snapshot and are applied to past windows: coins that died
            during the year are not in the test.
          </li>
          <li>One year of daily data (the Basic plan&apos;s history window) and a bear market. {e.windows.length} held-out windows of 30 days.</li>
        </ul>
      </section>

      <p className={s.foot}>
        Reproduce: <code>npx tsx scripts/eval.ts --seed {e.seed} --bags {e.design.bagsPerType} --windows {e.design.windowsUsed}</code> → <code>results/eval.json</code>. Protocol and targets:{" "}
        <code>eval/PREREGISTRATION.md</code>. Raw JSON: <Link href="/api/eval">/api/eval</Link>.
      </p>
    </main>
  );
}
