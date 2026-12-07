export interface Coin {
  id: number;
  symbol: string;
  name: string;
  slug: string;
  rank: number;
  priceUsd: number;
  mcapUsd: number;
  vol24hUsd: number;
  tags: string[];
  isStable: boolean;
}

/** One perpetual market for one base asset on one venue, as CoinMarketCap reports it. */
export interface PerpMarket {
  marketId: number;
  baseId: number;
  baseSymbol: string;
  venueId: number;
  venue: string;
  venueSlug: string;
  pair: string;
  quoteSymbol: string;
  price: number;
  oiUsd: number;
  vol24hUsd: number;
  /** As reported by the venue, per its own settlement interval (CMC gives no interval field). */
  fundingRate: number | null;
  indexBasis: number | null;
  /** CMC's own exclusions for this market ("price", "volume"). */
  exclusions: string[];
  outlier: boolean;
  updatedAt: string;
}

export interface Venue {
  id: number;
  name: string;
  slug: string;
  /** CMC derivatives-exchange rank (1 = best). */
  rank: number;
  /** Fractions, e.g. 0.0002 = 0.02 %. */
  makerFee: number;
  takerFee: number;
  liquidityScore: number;
  exchangeScore: number;
  oiUsd: number;
  volUsd: number;
}

export interface LiqRow {
  id: number;
  symbol: string;
  long1h: number;
  short1h: number;
  long4h: number;
  short4h: number;
  long24h: number;
  short24h: number;
  total24h: number;
  updatedAt: string;
}

/** Daily closes, oldest first. `t` are ISO dates (YYYY-MM-DD). */
export interface Series {
  id: number;
  t: string[];
  close: number[];
}
