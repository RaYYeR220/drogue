import { Suspense } from "react";
import type { Metadata } from "next";
import { Planner } from "./Planner";

export const metadata: Metadata = {
  title: "Plan a hedge · Drogue",
  description: "Paste the coins you won't sell and get a perp hedge: route, venue, size, weekly funding and the receipts behind every number.",
};

export default function PlanPage() {
  return (
    <main className="page">
      <Suspense>
        <Planner />
      </Suspense>
    </main>
  );
}
