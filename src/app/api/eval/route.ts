import evaluation from "../../../../results/eval.json";

export async function GET() {
  const { bags: _bags, ...rest } = evaluation as typeof evaluation & { bags: unknown };
  void _bags;
  return Response.json(rest);
}
