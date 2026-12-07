/**
 * Non-negative ridge regression: minimise ||y − Xw||² + λ||w||² subject to w ≥ 0.
 * X is n×k (rows are observations). k is small (≤ 15), so coordinate descent on the
 * normal equations is exact enough and has no dependencies.
 */
export function nnlsRidge(X: number[][], y: number[], lambda: number, sweeps = 2000): number[] {
  const n = X.length;
  const k = n ? X[0].length : 0;
  if (k === 0) return [];
  const G: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let t = 0; t < n; t++) {
    const row = X[t];
    for (let i = 0; i < k; i++) {
      b[i] += row[i] * y[t];
      for (let j = i; j < k; j++) G[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < i; j++) G[i][j] = G[j][i];
    G[i][i] += lambda;
  }
  const w = new Array<number>(k).fill(0);
  for (let s = 0; s < sweeps; s++) {
    let delta = 0;
    for (let j = 0; j < k; j++) {
      if (G[j][j] <= 0) continue;
      let acc = b[j];
      for (let i = 0; i < k; i++) if (i !== j) acc -= G[j][i] * w[i];
      const next = Math.max(0, acc / G[j][j]);
      delta = Math.max(delta, Math.abs(next - w[j]));
      w[j] = next;
    }
    if (delta < 1e-12) break;
  }
  return w;
}

export function predict(X: number[][], w: number[]): number[] {
  return X.map((row) => row.reduce((s, x, i) => s + x * w[i], 0));
}

export function mean(a: number[]): number {
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
}

export function variance(a: number[]): number {
  if (a.length < 2) return 0;
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
}

/** Share of the variance of y explained by yhat (can be negative out of sample). */
export function r2(y: number[], yhat: number[]): number {
  const m = mean(y);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < y.length; i++) {
    ssRes += (y[i] - yhat[i]) ** 2;
    ssTot += (y[i] - m) ** 2;
  }
  return ssTot === 0 ? 0 : 1 - ssRes / ssTot;
}

export function correlation(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa === 0 || sbb === 0 ? 0 : sab / Math.sqrt(saa * sbb);
}

/** Deterministic PRNG (mulberry32) so every eval run is reproducible from its seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
