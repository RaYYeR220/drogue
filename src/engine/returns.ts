import type { Series } from "@/domain/types";

/** Daily log returns keyed by the date of the later close. Gaps break the chain (no return across a missing day). */
export type ReturnMap = Map<string, number>;

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

export function logReturns(s: Series): ReturnMap {
  const out: ReturnMap = new Map();
  for (let i = 1; i < s.close.length; i++) {
    if (nextDay(s.t[i - 1]) !== s.t[i]) continue;
    const a = s.close[i - 1];
    const b = s.close[i];
    if (a > 0 && b > 0) out.set(s.t[i], Math.log(b / a));
  }
  return out;
}

export class ReturnStore {
  private readonly byId = new Map<number, ReturnMap>();

  constructor(series: Series[] = []) {
    for (const s of series) this.byId.set(s.id, logReturns(s));
  }

  has(id: number): boolean {
    return this.byId.has(id);
  }

  get(id: number): ReturnMap | undefined {
    return this.byId.get(id);
  }

  ids(): number[] {
    return [...this.byId.keys()];
  }

  /** Number of returns available for an id. */
  count(id: number): number {
    return this.byId.get(id)?.size ?? 0;
  }

  /**
   * Dates on which every id has a return, sorted ascending, optionally limited to
   * the last `days` of them and to dates ≤ `until`.
   */
  commonDates(ids: number[], opts: { days?: number; until?: string; from?: string } = {}): string[] {
    const maps = ids.map((id) => this.byId.get(id));
    if (maps.some((m) => !m)) return [];
    const [first, ...rest] = maps as ReturnMap[];
    let dates = [...first.keys()].filter((d) => rest.every((m) => m.has(d)));
    if (opts.until) dates = dates.filter((d) => d <= opts.until!);
    if (opts.from) dates = dates.filter((d) => d >= opts.from!);
    dates.sort();
    return opts.days ? dates.slice(-opts.days) : dates;
  }

  /** Values for one id on the given dates (0 where missing). */
  vector(id: number, dates: string[]): number[] {
    const m = this.byId.get(id);
    return dates.map((d) => m?.get(d) ?? 0);
  }
}
