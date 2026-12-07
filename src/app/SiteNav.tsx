"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/plan", "Plan"],
  ["/census", "Census"],
  ["/proof", "Proof"],
  ["/api-docs", "API"],
] as const;

export function SiteNav() {
  const path = usePathname();
  return (
    <nav className={`nav ${path === "/" ? "navOver" : ""}`}>
      <Link href="/" className="wordmark" aria-label="Drogue">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M4 10a6 6 0 0 1 12 0z" fill="#151512" />
          <path d="M4 10a6 6 0 0 0 12 0z" fill="#2f55e4" />
          <path d="M1 10h18" stroke="#151512" strokeWidth="1" />
        </svg>
        Drogue
      </Link>
      <div className="navLinks">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className={path === href ? "navOn" : undefined}>
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
