import { loadSnapshot } from "@/server/snapshot";

/** Snapshot receipts by id (live receipts travel inside each plan response). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const r = loadSnapshot().receipts.find((x) => x.id === id);
  return r ? Response.json(r) : Response.json({ error: "unknown receipt" }, { status: 404 });
}
