import type { Series } from "@/domain/types";

/** Compact daily history: one contiguous calendar from `start`, null on days CoinMarketCap had no close. */
export interface PackedHistory {
  start: string;
  days: number;
  coins: Record<string, Array<number | null>>;
}

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function dayIndex(start: string, d: string): number {
  return Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

const round = (x: number) => Number(x.toPrecision(7));

export function packHistory(series: Series[]): PackedHistory {
  const all = series.flatMap((s) => s.t);
  if (!all.length) return { start: "", days: 0, coins: {} };
  const start = all.reduce((a, b) => (a < b ? a : b));
  const end = all.reduce((a, b) => (a > b ? a : b));
  const days = dayIndex(start, end) + 1;
  const coins: PackedHistory["coins"] = {};
  for (const s of series) {
    const arr = new Array<number | null>(days).fill(null);
    s.t.forEach((d, i) => (arr[dayIndex(start, d)] = round(s.close[i])));
    coins[String(s.id)] = arr;
  }
  return { start, days, coins };
}

export function unpackHistory(p: PackedHistory): Series[] {
  return Object.entries(p.coins).map(([id, arr]) => {
    const t: string[] = [];
    const close: number[] = [];
    arr.forEach((v, i) => {
      if (v !== null && v > 0) {
        t.push(addDays(p.start, i));
        close.push(v);
      }
    });
    return { id: Number(id), t, close };
  });
}
