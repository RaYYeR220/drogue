import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import { SiteNav } from "./SiteNav";
import "./globals.css";

const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Drogue · Hold the bag. Short its shadow.",
  description:
    "Paste the coins you won't sell. Drogue shorts each one on the perp that tracks it best, sized, venue-picked and costed per week, every number traced to its CoinMarketCap call.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: { title: "Drogue · Hold the bag. Short its shadow.", description: "A perp hedge for the coins you won't sell, on CoinMarketCap data.", type: "website" },
  twitter: { card: "summary_large_image", title: "Drogue · Hold the bag. Short its shadow.", description: "A perp hedge for the coins you won't sell, on CoinMarketCap data." },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={mono.variable}>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
