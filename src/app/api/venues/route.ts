import { DEFAULT_POLICY } from "@/engine/venues";
import { loadSnapshot } from "@/server/snapshot";

/** The derivatives venues Drogue may route to (CoinMarketCap rank ≤ the trust policy's cut-off). */
export async function GET() {
  const venues = loadSnapshot()
    .venues.filter((v) => v.rank <= DEFAULT_POLICY.maxVenueRank)
    .sort((a, b) => a.rank - b.rank)
    .map(({ id, name, slug, rank, takerFee, oiUsd }) => ({ id, name, slug, rank, takerFee, oiUsd }));
  return Response.json({ venues });
}
