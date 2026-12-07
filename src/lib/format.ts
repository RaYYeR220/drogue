export const usd = (x: number, digits = 0) =>
  `${x < 0 ? "−" : ""}$${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const usdSigned = (x: number) => `${x >= 0 ? "+" : "−"}$${Math.abs(x).toLocaleString("en-US", { maximumFractionDigits: Math.abs(x) < 10 ? 2 : 0 })}`;

export const compactUsd = (x: number) => {
  const a = Math.abs(x);
  const one = (x: number) => x.toFixed(1).replace(/\.0$/, "");
  const s = a >= 1e9 ? `${one(a / 1e9)}B` : a >= 1e6 ? `${one(a / 1e6)}M` : a >= 1e3 ? `${one(a / 1e3)}k` : a.toFixed(0);
  return `${x < 0 ? "−" : ""}$${s}`;
};

export const pct = (x: number | null | undefined, digits = 1) => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(digits)}%`);

/** Funding as a rate per 8 h, e.g. 0.0100%. */
export const funding = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(4)}%`);

export const qty = (x: number) => (x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));

export const shortHash = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
