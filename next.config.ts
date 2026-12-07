import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: { root: path.resolve(import.meta.dirname) },
  // The dated CoinMarketCap snapshot is read at runtime by the API routes.
  outputFileTracingIncludes: {
    "/api/**": ["./data/**/*", "./results/**/*"],
    "/*": ["./data/**/*", "./results/**/*"],
  },
};

export default nextConfig;
