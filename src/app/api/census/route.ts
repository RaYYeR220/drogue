import census from "../../../../results/census.json";

export async function GET() {
  return Response.json(census);
}
