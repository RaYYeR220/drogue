import { clientKey } from "@/server/limits";
import { PlanInputError, planHedge } from "@/server/plan-service";

export const maxDuration = 60;

/** POST { holdings: [{ symbol | id, amount }], venues?: string[], horizonDays?: number, snapshot?: boolean } */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "body must be JSON" }, { status: 400 });
  }
  try {
    return Response.json(await planHedge(body, clientKey(request)));
  } catch (e) {
    if (e instanceof PlanInputError) return Response.json({ error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ error: "could not build the plan" }, { status: 500 });
  }
}
