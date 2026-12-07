import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Drogue · hedge the bag you won't sell",
  description: "Paste the coins you won't sell. Drogue shorts each one on the perp that tracks it best, sized, venue-picked and costed per week, every number traced to its CoinMarketCap call.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <nav className="nav">
          <Link href="/" className="wordmark">Drogue</Link>
          <div className="navLinks">
            <Link href="/plan">Plan</Link>
            <Link href="/census">Census</Link>
            <Link href="/proof">Proof</Link>
            <Link href="/api-docs">API</Link>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
