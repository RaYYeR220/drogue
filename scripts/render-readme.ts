/**
 * Every number in the docs is rendered from results/*.json and data/meta.json.
 * Markers look like  <!--v:census.coverage.pct|pct-->68.8%<!--/v-->  and are rewritten in place.
 *
 *   npx tsx scripts/render-readme.ts          # rewrite
 *   npx tsx scripts/render-readme.ts --check  # exit 1 if any doc is stale (used in CI)
 */
import { readFileSync, writeFileSync } from "node:fs";

const roots: Record<string, unknown> = {
  census: JSON.parse(readFileSync("results/census.json", "utf8")),
  eval: JSON.parse(readFileSync("results/eval.json", "utf8")),
  pilot: JSON.parse(readFileSync("results/eval-pilot.json", "utf8")),
  meta: JSON.parse(readFileSync("data/meta.json", "utf8")),
};

const formats: Record<string, (x: unknown) => string> = {
  raw: (x) => String(x),
  int: (x) => Math.round(Number(x)).toLocaleString("en-US"),
  pct: (x) => `${Number(x).toFixed(1)}%`,
  frac: (x) => `${(Number(x) * 100).toFixed(1)}%`,
  frac0: (x) => `${Math.round(Number(x) * 100)}%`,
  dec2: (x) => Number(x).toFixed(2),
  dec3: (x) => Number(x).toFixed(3),
  negfrac: (x) => `−${(Math.abs(Number(x)) * 100).toFixed(1)}%`,
  usdB: (x) => `$${(Number(x) / 1e9).toFixed(1)}B`,
  usdM: (x) => `$${(Number(x) / 1e6).toFixed(0)}M`,
  usd: (x) => `$${Math.round(Number(x)).toLocaleString("en-US")}`,
  date: (x) => String(x).slice(0, 10),
};

function lookup(path: string): unknown {
  let cur: unknown = roots;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) break;
    cur = Array.isArray(cur) && /^\d+$/.test(part) ? cur[Number(part)] : (cur as Record<string, unknown>)[part];
  }
  if (cur === undefined) throw new Error(`no value at ${path}`);
  return cur;
}

const files = ["README.md", "FEEDBACK.md", "CLAIMS.md", "JUDGES.md"];
const check = process.argv.includes("--check");
let stale = 0;
for (const f of files) {
  let text: string;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  const next = text.replace(/<!--v:([\w.]+)\|(\w+)-->([\s\S]*?)<!--\/v-->/g, (_m, path: string, fmt: string) => {
    const f = formats[fmt];
    if (!f) throw new Error(`unknown format ${fmt}`);
    return `<!--v:${path}|${fmt}-->${f(lookup(path))}<!--/v-->`;
  });
  if (next !== text) {
    stale++;
    if (!check) writeFileSync(f, next);
  }
}
if (check && stale) {
  console.error(`${stale} doc(s) out of date: run npm run render`);
  process.exit(1);
}
console.log(check ? "docs match results" : "docs rendered");
