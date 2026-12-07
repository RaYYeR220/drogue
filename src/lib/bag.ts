export interface BagRow {
  id?: number;
  symbol: string;
  name?: string;
  amount: number;
}

/** Bags people actually hold, sized in units. */
export const SAMPLE_BAGS: Array<{ name: string; note: string; rows: BagRow[] }> = [
  {
    name: "Solana season",
    note: "SOL, its LP token and two alts, plus dry powder",
    rows: [
      { id: 5426, symbol: "SOL", amount: 220 },
      { symbol: "JLP", amount: 1500 },
      { symbol: "LINK", amount: 900 },
      { symbol: "ENS", amount: 600 },
      { symbol: "NEXO", amount: 2000 },
      { symbol: "TRAC", amount: 3000 },
      { symbol: "NFT", amount: 2_000_000_000 },
      { symbol: "USDC", amount: 3000 },
    ],
  },
  {
    name: "Majors",
    note: "a plain large-cap bag",
    rows: [
      { id: 1, symbol: "BTC", amount: 0.5 },
      { id: 1027, symbol: "ETH", amount: 6 },
      { id: 5426, symbol: "SOL", amount: 150 },
      { symbol: "XRP", amount: 4000 },
    ],
  },
  {
    name: "Exchange tokens",
    note: "tokens with thin or no perps of their own",
    rows: [
      { symbol: "LEO", amount: 800 },
      { symbol: "CRO", amount: 60000 },
      { symbol: "KCS", amount: 400 },
      { symbol: "GT", amount: 700 },
      { symbol: "BNB", amount: 6 },
    ],
  },
];

/** `SOL:220,LINK:900` ⇄ rows (ids win over symbols: `5426:220`). */
export function encodeBag(rows: BagRow[]): string {
  return rows
    .filter((r) => r.amount > 0)
    .map((r) => `${r.id ?? r.symbol}:${+r.amount.toPrecision(10)}`)
    .join(",");
}

export function decodeBag(s: string | null | undefined): BagRow[] {
  if (!s) return [];
  return s
    .split(",")
    .map((part) => part.trim().split(":"))
    .filter(([k, v]) => k && v && Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 1e15)
    .slice(0, 25)
    .map(([k, v]) => (/^\d+$/.test(k) ? { id: Number(k), symbol: k, amount: Number(v) } : { symbol: k.toUpperCase(), amount: Number(v) }));
}

export function toRequest(rows: BagRow[]) {
  return rows.filter((r) => r.amount > 0).map((r) => (r.id ? { id: r.id, amount: r.amount } : { symbol: r.symbol, amount: r.amount }));
}
