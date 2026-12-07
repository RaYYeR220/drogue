import type { Metadata } from "next";
import Link from "next/link";
import census from "../../../results/census.json";
import { compactUsd } from "@/lib/format";
import s from "../doc.module.css";

export const metadata: Metadata = {
  title: "Perp census · Drogue",
  description: "How much of CoinMarketCap's top 400 can actually be hedged with perpetual futures, and how much reported open interest CoinMarketCap itself excludes.",
};

const pct = (x: number) => `${x.toFixed(1)}%`;

export default function CensusPage() {
  const c = census;
  const cap = c.coverage.capacity;
  const proxies = c.proxies.examples.filter((e) => e.kind === "PROXY").slice(0, 12);
  const naked = c.proxies.examples.filter((e) => e.kind === "NAKED").slice(0, 8);
  return (
    <main className={s.doc}>
      <p className={s.eyebrow}>Census · CoinMarketCap data as of {c.asOf.slice(0, 10)}</p>
      <h1 className={s.h1}>
        Only {cap[2].coins} of the top {c.universe} coins can take a {compactUsd(cap[2].usd)} hedge on their own perp.
      </h1>
      <p className={s.lede}>
        {c.coverage.withTrustedPerp} of CoinMarketCap&apos;s top {c.universe} coins ({pct(c.coverage.pct)}) have a perpetual that Drogue trusts: on one of CMC&apos;s top {c.policy.maxVenueRank} derivatives venues, not
        excluded by CMC, open interest in line with volume. They hold {pct(c.coverage.mcapPct)} of the market cap. But a hedge can only take a small slice of a market without moving it, and at 1% of
        trusted open interest the list shrinks fast.
      </p>

      <section className={s.section}>
        <h2 className={s.h2}>How big a short each coin can absorb</h2>
        <div className={s.ladder}>
          {cap.map((x) => (
            <div key={x.usd} className={s.rung}>
              <span className={s.rungSize}>{compactUsd(x.usd)}</span>
              <span className={s.rungTrack}>
                <span className={s.rungBar} style={{ display: "block", width: `${(x.coins / c.universe) * 100}%` }} />
              </span>
              <span className={s.rungCount}>
                {x.coins} coins · {pct(x.pct)}
              </span>
            </div>
          ))}
        </div>
        <h3 className={s.h3}>By CoinMarketCap rank</h3>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Coins</th>
              <th>With a trusted perp</th>
            </tr>
          </thead>
          <tbody>
            {c.coverage.byBand.map((b) => (
              <tr key={b.band}>
                <td>{b.band}</td>
                <td>{b.coins}</td>
                <td>
                  {b.withTrustedPerp} ({pct(b.pct)})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>
          {pct(c.openInterest.cmcExcludedPct)} of reported perp open interest sits in markets CoinMarketCap itself excludes
        </h2>
        <p>
          Across {c.openInterest.markets.toLocaleString("en-US")} perpetual markets on CMC&apos;s top {c.openInterest.venues} derivatives venues, {compactUsd(c.openInterest.totalUsd)} of open interest is reported. CoinMarketCap marks
          markets it doesn&apos;t trust with <code>exclusions</code> (price, volume) or <code>outlier_detected</code>; {compactUsd(c.openInterest.cmcExcludedUsd)} of the open interest is in those. A hedge planner that ranks venues by raw
          open interest sends you there. Drogue drops them, plus markets whose open interest is out of line with their volume.
        </p>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Why a market is left out</th>
              <th>Open interest</th>
              <th>Share</th>
            </tr>
          </thead>
          <tbody>
            {c.openInterest.dropReasons.slice(0, 6).map((r) => (
              <tr key={r.reason}>
                <td>{r.reason}</td>
                <td>{compactUsd(r.usd)}</td>
                <td>{pct(r.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className={s.h3}>Open interest that doesn&apos;t add up, and isn&apos;t excluded</h3>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Venue</th>
              <th>Market</th>
              <th>Open interest</th>
              <th>24h volume</th>
            </tr>
          </thead>
          <tbody>
            {c.openInterest.absurd.slice(0, 6).map((a) => (
              <tr key={a.venue + a.pair}>
                <td>{a.venue}</td>
                <td>{a.pair}</td>
                <td>{compactUsd(a.oiUsd)}</td>
                <td>{compactUsd(a.vol24hUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Funding: who gets paid to be short</h2>
        <p>
          On {pct(c.funding.shortsPaidPct)} of trusted perp markets ({pct(c.funding.shortsPaidOiPct)} of their open interest) funding is positive right now, so a hedge earns carry there. {c.funding.hourlyMarkets} markets settle
          every hour rather than every 8 hours. CoinMarketCap reports both in the same <code>funding_rate</code> field, so Drogue normalises to 8 hours, and labels the {c.funding.intervalAssumedMarkets} markets on venues whose
          interval it could not confirm.
        </p>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Coins with no perp of their own</h2>
        <p>
          {c.proxies.coinsWithoutPerp} coins in the top {c.universe} have no trusted perp. For {c.proxies.proxied} of them ({pct(c.proxies.proxiedPct)}), a basket of at most three liquid perps explains at least 15% of their daily moves
          on held-back days (median {Math.round(c.proxies.medianR2 * 100)}%). The other {c.proxies.naked} move with nothing liquid, and Drogue says so instead of selling a hedge that isn&apos;t one.
        </p>
        <div className={s.twoCol}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Coin</th>
                <th>Stand-in</th>
                <th>Explains</th>
              </tr>
            </thead>
            <tbody>
              {proxies.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.symbol} <span className={s.muted}>#{p.rank}</span>
                  </td>
                  <td className={s.mono}>{p.weights}</td>
                  <td>{Math.round((p.r2 ?? 0) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className={s.table}>
            <thead>
              <tr>
                <th>No stand-in</th>
                <th>Best proxy explains</th>
              </tr>
            </thead>
            <tbody>
              {naked.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.symbol} <span className={s.muted}>#{p.rank}</span>
                  </td>
                  <td>{Math.max(0, Math.round((p.r2 ?? 0) * 100))}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className={s.foot}>
        Reproduce: <code>npm run census</code> on the snapshot in <code>data/</code> → <code>results/census.json</code>. Raw JSON: <Link href="/api/census">/api/census</Link>.
      </p>
    </main>
  );
}
