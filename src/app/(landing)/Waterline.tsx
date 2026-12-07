"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { HeroData, HeroHolding } from "./hero-data";
import s from "./landing.module.css";

type Pt = { x: number; y: number };
interface Planned extends HeroHolding {
  N: number;
  F: number;
  Ns: number;
  Cn: number;
  rc: number;
  rs: number;
  rx: number;
  cx: number;
}
interface Dot {
  k: number;
  type: "coin" | "cash" | "cap" | "lost" | "short";
  home: Pt;
  to?: Pt;
  rank: number;
  jit: number;
  delay?: number;
}
interface Scene {
  plan: Planned[];
  dots: Dot[];
  rain: Array<{ u: number; ph: number; len: number; sp: number }>;
  cell: number;
  waterY: number;
  regionTop: number;
  maxC: number;
  maxS: number;
  narrow: boolean;
  left: number;
  right: number;
  navB: number;
}

const usd0 = (x: number) => `${x < 0 ? "−" : ""}$${Math.round(Math.abs(x)).toLocaleString("en-US")}`;

/** The landing hero: the bag on a waterline, its shorts mirrored below, the bag's real worst week sweeping through. */
export function Waterline({ data }: { data: HeroData }) {
  const heroRef = useRef<HTMLElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const proofRef = useRef<HTMLParagraphElement>(null);
  const legendRef = useRef<HTMLSpanElement>(null);
  const ruRef = useRef<HTMLElement>(null);
  const rhRef = useRef<HTMLElement>(null);
  const days = (() => {
    if (!data.worst) return ["", "", "", "", "", "", ""];
    const out: string[] = [];
    const t = new Date(`${data.worst.start}T00:00:00Z`);
    for (let i = 0; i < 7; i++) {
      out.push(t.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }));
      t.setUTCDate(t.getUTCDate() + 1);
    }
    return out;
  })();

  useEffect(() => {
    const hero = heroRef.current!;
    const cv = cvRef.current!;
    const ctx = cv.getContext("2d")!;
    const BAG = data.bag;
    const risky = BAG.filter((h) => h.kind !== "CASH").reduce((a, h) => a + h.usd, 0);
    const DD = data.worst && risky > 0 ? Math.abs(data.worst.unhedgedUsd) / risky : 0.25;
    const C = { ink: [21, 21, 18], ink2: [92, 90, 84], ink3: [142, 139, 131], acc: [47, 85, 228], lost: [160, 156, 147] };
    const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const eOut = (t: number) => 1 - Math.pow(1 - t, 4);
    const eIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let S: Scene | null = null;
    let raf = 0;
    let alive = true;

    function slots(n: number) {
      const out: Array<{ x: number; y: number; d: number }> = [];
      const R = Math.ceil(Math.sqrt(n * 0.75)) + 3;
      for (let j = 0; j <= R * 1.2; j++) {
        const y = 0.5 + j * 0.866;
        for (let i = -R - 1; i <= R + 1; i++) {
          const x = i + (j % 2 ? 0.5 : 0);
          out.push({ x, y, d: Math.hypot(x, y * 1.02) });
        }
      }
      out.sort((a, b) => a.d - b.d || a.x - b.x);
      return out.slice(0, n);
    }
    const radiusOf = (n: number) => Math.sqrt(0.5513 * n) + 0.6;

    function build() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = hero.clientWidth;
      H = hero.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const narrow = W < 720;
      const heroTop = hero.getBoundingClientRect().top;
      const regionTop = proofRef.current!.getBoundingClientRect().bottom - heroTop + (narrow ? 24 : 30);
      const regionBot = H - (narrow ? 56 : 60);
      const regionH = Math.max(160, regionBot - regionTop);
      const contW = Math.min(W - (narrow ? 28 : 120), 1480);
      const gap = narrow ? 12 : 42;
      const labelUp = narrow ? 16 : 22;
      const labelDown = narrow ? 8 : 36;
      let perDot = 25;
      let cell = 6;
      let plan: Planned[] = [];
      for (perDot of [25, 50, 100, 200, 400]) {
        plan = BAG.map((h) => {
          const N = Math.max(1, Math.round(h.usd / perDot));
          const F = h.kind === "CASH" ? 0 : Math.max(1, Math.round(N * DD));
          const Ns = Math.round(h.shortUsd / perDot);
          const Cn = h.kind === "DIRECT" ? F : h.kind === "PROXY" ? Math.round(F * h.r2) : 0;
          const rc = radiusOf(N);
          const rs = Ns + Cn ? radiusOf(Ns + Cn) : 0;
          return { ...h, N, F, Ns, Cn, rc, rs, rx: Math.max(rc, rs), cx: 0 };
        });
        const sumX = plan.reduce((a, p) => a + 2 * p.rx, 0);
        const maxC = Math.max(...plan.map((p) => p.rc));
        const maxS = Math.max(...plan.map((p) => p.rs));
        const cw = (contW - gap * (plan.length - 1)) / sumX;
        const ch = (regionH - labelUp - labelDown) / (maxC + maxS + 1.2);
        cell = Math.min(cw, ch, narrow ? 7 : 8.2);
        if (cell >= (narrow ? 4.6 : 5.2)) break;
      }
      if (legendRef.current) legendRef.current.textContent = `1 dot = $${perDot} · blue = the short`;
      const maxC = Math.max(...plan.map((p) => p.rc));
      const maxS = Math.max(...plan.map((p) => p.rs));
      const sceneH = (maxC + maxS) * cell + labelUp + labelDown;
      const waterY = Math.round(regionTop + labelUp + maxC * cell + Math.max(0, (regionH - sceneH) * (narrow ? 0.3 : 0.42))) + 0.5;
      const totalW = plan.reduce((a, p) => a + 2 * p.rx * cell, 0) + gap * (plan.length - 1);
      let x = (W - totalW) / 2;
      seed = 11;
      const dots: Dot[] = [];
      plan.forEach((p, k) => {
        p.cx = x + p.rx * cell;
        x += 2 * p.rx * cell + gap;
        const cs = slots(p.N);
        const ss = slots(p.Ns + p.Cn);
        const fall = cs.slice(p.N - p.F);
        const minX = Math.min(...fall.map((q) => q.x), 0);
        const maxX = Math.max(...fall.map((q) => q.x), 1);
        cs.forEach((sl, i) => {
          const home = { x: p.cx + sl.x * cell, y: waterY - sl.y * cell };
          const d: Dot = { k, home, rank: i / p.N, jit: rnd(), type: "coin" };
          if (i < p.N - p.F) d.type = p.kind === "CASH" ? "cash" : "coin";
          else {
            const j = i - (p.N - p.F);
            d.delay = ((sl.x - minX) / Math.max(1e-6, maxX - minX)) * 0.42 + rnd() * 0.06;
            if (j < p.Cn) {
              const t = ss[p.Ns + j];
              d.type = "cap";
              d.to = { x: p.cx + t.x * cell, y: waterY + t.y * cell };
            } else {
              d.type = "lost";
              d.to =
                p.kind === "NAKED"
                  ? { x: p.cx + (rnd() - 0.5) * p.rc * cell * 2.2, y: waterY + p.rc * cell * 1.5 + 6 + rnd() * 8 }
                  : { x: p.cx + (rnd() - 0.5) * p.rx * cell * 1.4, y: waterY + Math.max(p.rs, 1.2) * cell + 50 + rnd() * 10 };
            }
          }
          dots.push(d);
        });
        for (let i = 0; i < p.Ns; i++) {
          const sl = ss[i];
          dots.push({ k, type: "short", home: { x: p.cx + sl.x * cell, y: waterY + sl.y * cell }, rank: i / Math.max(1, p.Ns), jit: rnd() });
        }
      });
      const rain = Array.from({ length: narrow ? 46 : 90 }, () => ({ u: rnd(), ph: rnd(), len: 14 + rnd() * 26, sp: 0.7 + rnd() * 0.6 }));
      const left = plan[0].cx - plan[0].rx * cell;
      const right = plan[plan.length - 1].cx + plan[plan.length - 1].rx * cell;
      S = { plan, dots, rain, cell, waterY, regionTop, maxC, maxS, narrow, left, right, navB: 70 };
    }

    const frontX = (p: number) => lerp(S!.left - 150, S!.right + 150, p);
    const hitOf = (p: number, k: number) => {
      const q = S!.plan[k];
      const a = q.cx - q.rx * S!.cell - 60;
      return clamp((frontX(p) - a) / (2 * q.rx * S!.cell + 170));
    };

    function draw(t: number, p: number, asm: number, frontA: number) {
      const { plan, dots, cell, waterY, narrow } = S!;
      ctx.clearRect(0, 0, W, H);
      const r = Math.max(1.05, cell * 0.33);
      ctx.fillStyle = rgba(C.ink, 0.1);
      ctx.fillRect(0, waterY - 0.5, W, 1);
      const g = ctx.createLinearGradient(S!.left - 80, 0, S!.right + 80, 0);
      g.addColorStop(0, rgba(C.ink, 0));
      g.addColorStop(0.12, rgba(C.ink, 0.42));
      g.addColorStop(0.88, rgba(C.ink, 0.42));
      g.addColorStop(1, rgba(C.ink, 0));
      ctx.fillStyle = g;
      ctx.fillRect(S!.left - 80, waterY - 0.5, S!.right - S!.left + 160, 1);

      const fx = frontX(p);
      if (frontA > 0.01) {
        const band = narrow ? 110 : 190;
        const top = S!.navB;
        const bot = waterY;
        const sg = ctx.createLinearGradient(fx - band, 0, fx + 8, 0);
        sg.addColorStop(0, rgba(C.ink, 0));
        sg.addColorStop(0.8, rgba(C.ink, 1));
        sg.addColorStop(1, rgba(C.ink, 0));
        ctx.fillStyle = sg;
        const y0 = S!.regionTop - 30;
        const steps = 12;
        const hh = (waterY - y0) / steps;
        for (let i = 0; i < steps; i++) {
          ctx.globalAlpha = 0.032 * frontA * ((i + 1) / steps);
          ctx.fillRect(fx - band, y0 + i * hh, band + 8, hh + 0.5);
        }
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1;
        for (const d of S!.rain) {
          const span = bot - top + 40;
          const y = top - 40 + ((t * 0.42 * d.sp * span) / 1000 + d.ph * span) % span;
          const x = fx - band * d.u + (y - top) * 0.05;
          const yf = clamp((y - S!.regionTop + 120) / 160);
          const a = (0.06 + 0.16 * yf) * Math.sin(Math.PI * clamp(1 - d.u)) * frontA;
          ctx.strokeStyle = rgba(C.ink, a);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - d.len * 0.22, Math.min(bot, y + d.len));
          ctx.stroke();
        }
        ctx.fillStyle = rgba(C.ink, 0.22 * frontA);
        ctx.fillRect(Math.round(fx) - 0.5, S!.regionTop - 4, 1, waterY + S!.maxS * cell + 10 - S!.regionTop);
        const day = days[Math.min(6, Math.max(0, Math.floor(p * 7)))];
        ctx.font = `500 ${narrow ? 10 : 11}px "Geist Mono", ui-monospace, monospace`;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = rgba(C.ink, 0.75 * frontA);
        ctx.fillText(day, fx + 7, S!.regionTop + 6);
      }

      const hit = plan.map((_, k) => hitOf(p, k));
      for (const d of dots) {
        const q = plan[d.k];
        const h = hit[d.k];
        let x = d.home.x;
        let y = d.home.y;
        let col = C.ink;
        let a = 0.9;
        if (d.type === "short") {
          const st = clamp((asm - 0.42 - d.rank * 0.34) / 0.24);
          if (st <= 0) continue;
          const e = eOut(st);
          y = lerp(waterY, d.home.y, e);
          x += Math.sin(y * 0.09 + t * 0.0016) * 0.7 * clamp((y - waterY) / 30);
          col = C.acc;
          a = 0.58 * e;
        } else {
          const st = clamp((asm * 1.5 - d.rank * 0.62) / 0.5);
          if (st <= 0) continue;
          const e = eOut(st);
          y = d.home.y - (1 - e) * 26;
          a = 0.9 * e;
          if (q.kind === "PROXY" && h > 0 && h < 1) x += Math.sin(t * 0.021 + d.k) * Math.sqrt(1 - q.r2) * 2.6 * Math.sin(Math.PI * h);
          if (q.kind === "NAKED") y += eIO(h) * q.rc * cell * 0.42;
          if (d.type === "cap" || d.type === "lost") {
            const f = clamp((h - (d.delay ?? 0)) / 0.5);
            if (f > 0) {
              ctx.strokeStyle = rgba(C.ink, 0.22 * clamp(f * 3) * e);
              ctx.lineWidth = 0.8;
              ctx.beginPath();
              ctx.arc(d.home.x, d.home.y + (q.kind === "NAKED" ? eIO(h) * q.rc * cell * 0.42 : 0), r * 0.85, 0, 6.2832);
              ctx.stroke();
              const ef = eIO(f);
              const cx = d.home.x;
              const cy = waterY + 4;
              const to = d.to!;
              x = (1 - ef) * (1 - ef) * d.home.x + 2 * (1 - ef) * ef * cx + ef * ef * to.x;
              y = (1 - ef) * (1 - ef) * y + 2 * (1 - ef) * ef * cy + ef * ef * to.y;
              if (y > waterY) {
                if (d.type === "cap") {
                  col = C.acc;
                  a = 0.7 + 0.3 * ef;
                } else if (q.kind === "PROXY") {
                  col = C.acc;
                  a = 0.9 - 0.55 * ef;
                } else {
                  col = C.lost;
                  a = 0.9 - 0.25 * ef;
                }
              }
            }
          }
          if (d.type === "cash") {
            ctx.strokeStyle = rgba(C.ink, 0.7 * e);
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(x, y, r * 0.92, 0, 6.2832);
            ctx.stroke();
            continue;
          }
          if (q.kind === "NAKED" && y > waterY && d.type !== "lost") a *= 0.38;
        }
        ctx.fillStyle = rgba(col, a);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.fill();
      }

      const la = clamp((asm - 0.55) / 0.35);
      if (la > 0) {
        for (const [k, q] of plan.entries()) {
          if (narrow && q.rx * cell * 2 < 26) continue;
          const nakedDrop = q.kind === "NAKED" ? eIO(hit[k]) * q.rc * cell * 0.42 : 0;
          const ty = waterY - q.rc * cell - (narrow ? 6 : 10) + nakedDrop;
          ctx.textBaseline = "alphabetic";
          if (narrow) {
            ctx.textAlign = "center";
            ctx.font = '500 10px "Satoshi", sans-serif';
            ctx.fillStyle = rgba(C.ink, 0.85 * la);
            ctx.fillText(q.sym, q.cx, ty);
            continue;
          }
          const val = `$${Math.round(q.usd).toLocaleString("en-US")}`;
          ctx.font = '500 12.5px "Satoshi", sans-serif';
          const wn = ctx.measureText(`${q.sym} `).width;
          ctx.font = '400 11px "Geist Mono", monospace';
          const wv = ctx.measureText(val).width;
          const x0 = q.cx - (wn + wv) / 2;
          ctx.textAlign = "left";
          ctx.font = '500 12.5px "Satoshi", sans-serif';
          ctx.fillStyle = rgba(C.ink, 0.92 * la);
          ctx.fillText(q.sym, x0, ty);
          ctx.font = '400 11px "Geist Mono", monospace';
          ctx.fillStyle = rgba(C.ink2, 0.9 * la);
          ctx.fillText(val, x0 + wn, ty);
          ctx.textAlign = "center";
          const by = q.kind === "NAKED" ? waterY + q.rc * cell * 1.5 + 32 : waterY + Math.max(q.rs, 1.2) * cell + 17;
          const muted = q.kind === "NAKED" || q.kind === "CASH";
          ctx.font = '400 10.5px "Geist Mono", monospace';
          ctx.fillStyle = muted ? rgba(C.ink3, 0.95 * la) : rgba(C.acc, 0.95 * la);
          q.route.forEach((ln, i) => ctx.fillText(ln, q.cx, by + i * 14));
        }
      }
    }

    const ASM = 1300;
    const START = 500;
    const STORM = 8000;
    const REST = 4000;
    const REW = 1300;
    const GAP = 500;
    const CYCLE = STORM + REST + REW + GAP;
    let t0: number | null = null;
    let drag = false;
    let override: number | null = null;
    let resumeAt = 0;

    function phase(ms: number) {
      const asm = clamp(ms / ASM);
      const m = ms - START;
      if (m < 0) return { asm, p: 0, frontA: 0 };
      const c = m % CYCLE;
      if (c < STORM) return { asm, p: c / STORM, frontA: clamp(c / 400) * clamp((STORM - c) / 500) };
      if (c < STORM + REST) return { asm, p: 1, frontA: 0 };
      if (c < STORM + REST + REW) return { asm, p: 1 - eIO((c - STORM - REST) / REW), frontA: 0 };
      return { asm, p: 0, frontA: 0 };
    }
    const setReadout = (p: number) => {
      const done = p >= 0.995;
      ruRef.current?.classList.toggle(s.wait, !done);
      rhRef.current?.classList.toggle(s.wait, !done);
    };
    function frame(now: number) {
      if (!S || !alive) return;
      if (t0 === null) t0 = now;
      let st: { asm: number; p: number; frontA: number };
      if (drag) st = { asm: 1, p: override ?? 0, frontA: 1 };
      else if (override !== null) {
        const p = clamp(override + (now - resumeAt) / STORM);
        st = { asm: 1, p, frontA: p < 1 ? 1 : 0 };
        if (p >= 1) {
          t0 = now - (START + STORM);
          override = null;
        }
      } else st = phase(now - t0);
      draw(now, st.p, st.asm, st.frontA);
      setReadout(st.p);
      raf = requestAnimationFrame(frame);
    }

    const inScene = (y: number) => S !== null && y > S.regionTop - 20;
    const pFromX = (x: number) => clamp((x - (S!.left - 150)) / (S!.right - S!.left + 300));
    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const y = e.clientY - r.top;
      cv.style.cursor = drag ? "grabbing" : inScene(y) ? "ew-resize" : "default";
      if (drag) {
        override = pFromX(e.clientX - r.left);
        if (reduce) draw(performance.now(), override, 1, 1);
        setReadout(override);
      }
    };
    const onDown = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      if (!inScene(e.clientY - r.top)) return;
      drag = true;
      override = pFromX(e.clientX - r.left);
      cv.setPointerCapture(e.pointerId);
      if (reduce) draw(performance.now(), override, 1, 1);
    };
    const onUp = () => {
      if (!drag) return;
      drag = false;
      resumeAt = performance.now();
      if (reduce) draw(performance.now(), override ?? 1, 1, 0);
    };
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointerup", onUp);
    cv.addEventListener("pointercancel", onUp);
    let rt: ReturnType<typeof setTimeout>;
    const onResize = () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        build();
        if (reduce) draw(0, override ?? 1, 1, 0);
      }, 120);
    };
    window.addEventListener("resize", onResize);

    const go = () => {
      if (!alive) return;
      build();
      requestAnimationFrame(() => hero.classList.add(s.isIn));
      if (reduce) {
        draw(0, 1, 1, 0);
        setReadout(1);
      } else raf = requestAnimationFrame(frame);
    };
    const fontsReady = document.fonts
      ? Promise.race([
          Promise.all([document.fonts.load('500 12px "Satoshi"'), document.fonts.load('400 11px "Geist Mono"'), document.fonts.load('500 104px "Satoshi"')]),
          new Promise((r) => setTimeout(r, 1200)),
        ])
      : Promise.resolve();
    fontsReady.then(go, go);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("pointerup", onUp);
      cv.removeEventListener("pointercancel", onUp);
    };
    // The scene is built once per data set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const w = data.worst;
  return (
    <section className={s.hero} ref={heroRef}>
      <canvas
        ref={cvRef}
        className={s.scene}
        aria-label="Your bag on a waterline: each coin as a mound of dots, its short mirrored below in blue. The bag's real worst week sweeps through; value the coins lose falls into their shorts."
      />
      <div className={s.pool} />
      <div className={s.grain} />
      <div className={s.claim}>
        <h1 className={`${s.h1} ${s.rv}`} style={{ ["--d" as string]: ".05s" }}>
          <span>Hold the bag.</span>
          <span>Short its shadow.</span>
        </h1>
        <p className={`${s.sub} ${s.rv}`} style={{ ["--d" as string]: ".15s" }}>
          <span>Paste the coins you won&apos;t sell. Drogue shorts each one on the perp that tracks it best,</span>{" "}
          <span>sized, venue-picked and costed per week, every number traced to its CoinMarketCap call.</span>
        </p>
        <div className={`${s.ctas} ${s.rv}`} style={{ ["--d" as string]: ".22s" }}>
          <Link className={`${s.btn} ${s.btnP}`} href="/plan">
            Hedge a bag <i />
          </Link>
          <Link className={`${s.btn} ${s.btnS}`} href="/census">
            See the census
          </Link>
        </div>
        <p className={`${s.proof} ${s.rv}`} ref={proofRef} style={{ ["--d" as string]: ".28s" }}>
          <span className={s.dot} aria-hidden="true" />
          <span>
            Live on CoinMarketCap data · {data.perpMarkets.toLocaleString("en-US")} perp markets across {data.venues} venues
          </span>
        </p>
      </div>
      <div className={`${s.foot} ${s.rv}`} style={{ ["--d" as string]: ".4s" }}>
        <div className={s.footIn}>
          <span className={s.l} ref={legendRef}>
            1 dot = $25 · blue = the short
          </span>
          {w && (
            <div className={s.readout} aria-live="polite">
              <span>
                Worst week {w.start} → {w.end.slice(5)}
              </span>
              <span className={s.sep} />
              <span>
                unhedged{" "}
                <b className={s.wait} ref={ruRef}>
                  {usd0(w.unhedgedUsd)}
                </b>
              </span>
              <span className={s.sep} />
              <span className={s.acc}>
                with Drogue{" "}
                <b className={s.wait} ref={rhRef}>
                  {usd0(w.hedgedUsd)}
                </b>
              </span>
            </div>
          )}
          <span className={s.r}>drag the storm ↔</span>
        </div>
      </div>
    </section>
  );
}
