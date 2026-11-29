import Link from "next/link";
import { AirDashboard } from "@/components/air/AirDashboard";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Civic Air Quality &amp; Evidence
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Check current air quality, compare against WHO 2021 and national standards, or build a
            SHA-256 verifiable Evidence Pack — no login required.
          </p>
        </div>

        <Link
          href="/demo"
          className="inline-flex h-9 items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-accent"
        >
          Open zero-key Demo Mode
        </Link>
      </section>

      <AirDashboard mode="live" />
    </div>
  );
}
