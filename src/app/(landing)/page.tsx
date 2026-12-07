import Link from "next/link";
import census from "../../../results/census.json";
import evaluation from "../../../results/eval.json";
import { heroData } from "./hero-data";
import { Waterline } from "./Waterline";
import s from "./landing.module.css";

const f = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function Landing() {
  const data = heroData(census.trustedMarkets, census.trustedVenues);
  const mid = evaluation.summary.mid;
  const jlp = data.bag.find((h) => h.sym === "JLP");
  const sol = data.bag.find((h) => h.sym === "SOL");
  const nft = data.bag.find((h) => h.sym === "NFT");
  return (
    <main>
      <Waterline data={data} />

      <section className={s.band} aria-labelledby="how">
        <p className={s.kicker}>How it works</p>
        <h2 id="how" className={s.h2}>
          Each coin gets the short that actually tracks it.
        </h2>
        <div className={s.steps}>
          <div className={s.step}>
            <span className={s.stepN}>01</span>
            <h3 className={s.stepT}>Paste the bag</h3>
            <p className={s.stepB}>Coins and amounts, from CoinMarketCap&apos;s top 500. No wallet, no sign-up. The bag lives in the URL, so a plan is a link you can send.</p>
          </div>
          <div className={s.step}>
            <span className={s.stepN}>02</span>
            <h3 className={s.stepT}>Route every coin</h3>
            <p className={s.stepB}>
              Its own perp if a trusted market can take the size. If not, a basket of up to three liquid perps fitted on a year of daily prices. If nothing tracks it, Drogue says so.
            </p>
            {jlp && nft && (
              <p className={s.example}>
                JLP → {jlp.route.join(" ")}
                <br />
                NFT → {nft.route.join(" ")}
              </p>
            )}
          </div>
          <div className={s.step}>
            <span className={s.stepN}>03</span>
            <h3 className={s.stepT}>Place the shorts</h3>
            <p className={s.stepB}>
              On venues CoinMarketCap ranks and doesn&apos;t exclude, at no more than 1% of a market&apos;s open interest, scored by the funding the short collects after fees. Every number links to its API call.
            </p>
            {sol && <p className={s.example}>SOL → {sol.route[0]}</p>}
          </div>
        </div>
      </section>

      <section className={s.band} aria-labelledby="proof">
        <div className={s.split}>
          <div>
            <p className={s.kicker}>Proof · held-out, pre-registered</p>
            <h2 id="proof" className={s.h2}>
              Shorting BTC hedges half an alt bag. Hedging each coin hedges almost all of it.
            </h2>
            <p className={s.lede}>
              {evaluation.design.bagsPerType} random mid-cap bags, each hedge fitted on the 120 days before a 30-day window it never saw. Median share of daily swings removed:
            </p>
            <Link className={s.more} href="/proof">
              Read the test →
            </Link>
          </div>
          <div className={s.vs}>
            {[
              ["Short BTC 1:1", mid.medianHE.BTC_1TO1, false],
              ["Short BTC × beta", mid.medianHE.BTC_BETA, false],
              ["Drogue", mid.medianHE.DROGUE, true],
            ].map(([label, v, acc]) => (
              <div key={label as string} className={s.vsRow}>
                <span className={s.vsLabel}>{label as string}</span>
                <span className={s.vsTrack}>
                  <span className={`${s.vsFill} ${acc ? s.vsFillAcc : ""}`} style={{ display: "block", width: `${Math.max(0, (v as number) * 100)}%` }} />
                </span>
                <span className={s.vsNum}>{f(v as number)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={s.band} aria-labelledby="census">
        <p className={s.kicker}>Census · CoinMarketCap data as of {census.asOf.slice(0, 10)}</p>
        <h2 id="census" className={s.h2}>
          Most coins have a perp. Few can take a real hedge.
        </h2>
        <div className={s.facts}>
          <div className={s.fact}>
            <div className={s.factN}>{census.coverage.withTrustedPerp}</div>
            <p className={s.factT}>of the top {census.universe} coins have a perp on a venue CoinMarketCap ranks and doesn&apos;t exclude.</p>
          </div>
          <div className={s.fact}>
            <div className={s.factN}>{census.coverage.capacity[2].coins}</div>
            <p className={s.factT}>can take a $1M short at 1% of open interest. {census.coverage.capacity[1].coins} can take $100k.</p>
          </div>
          <div className={s.fact}>
            <div className={s.factN}>{census.openInterest.cmcExcludedPct.toFixed(1)}%</div>
            <p className={s.factT}>of perp open interest on the top {census.openInterest.venues} venues sits in markets CoinMarketCap itself excludes from price or volume.</p>
          </div>
        </div>
        <Link className={s.more} href="/census">
          See the census →
        </Link>
      </section>

      <section className={s.band} aria-labelledby="agents">
        <div className={s.split}>
          <div>
            <p className={s.kicker}>For scripts and agents</p>
            <h2 id="agents" className={s.h2}>
              The same plan as an API and an MCP tool.
            </h2>
            <p className={s.lede}>
              <code>plan_hedge</code>, <code>perp_coverage</code> and <code>perp_census</code> over Streamable HTTP, a REST endpoint, and a CLI. Every answer carries the CoinMarketCap receipts behind its numbers.
            </p>
            <Link className={s.more} href="/api-docs">
              API and MCP →
            </Link>
          </div>
          <pre className={s.code}>{`POST /api/plan
{ "holdings": [ { "symbol": "SOL",  "amount": 220 },
                { "symbol": "NEXO", "amount": 2000 } ],
  "venues": ["binance", "hyperliquid"] }

→ mode: "live", routes, legs, funding,
  worst week, receipts[ endpoint, sha256 ]`}</pre>
        </div>
      </section>

      <footer className={s.footer}>
        <span>Market data from CoinMarketCap. Drogue plans hedges; it never places orders or touches funds. Not financial advice.</span>
        <span>
          <a href="https://github.com/RaYYeR220/drogue">GitHub</a> · <Link href="/proof">Proof</Link> · <Link href="/census">Census</Link> · <Link href="/api-docs">API</Link>
        </span>
      </footer>
    </main>
  );
}
