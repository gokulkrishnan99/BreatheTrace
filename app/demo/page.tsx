import { AirDashboard } from "@/components/air/AirDashboard";
import { Badge } from "@/components/ui/badge";
import { getCurrentAir, getForecast48h } from "@/lib/sources";

export const dynamic = "force-dynamic";

/**
 * Zero-key Demo Mode route rendering deterministic pre-cached Bengaluru & Delhi fixtures.
 */
export default async function DemoPage() {
  const [initialAir, initialForecast] = await Promise.all([
    getCurrentAir({ lat: 12.97, lon: 77.64, mode: "demo", demoCity: "bengaluru" }),
    getForecast48h({ lat: 12.97, lon: 77.64, mode: "demo", demoCity: "bengaluru" }),
  ]);

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <Badge variant="secondary">Zero-Key Demo Mode</Badge>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Interactive Demo Mode (Bengaluru &amp; Delhi)
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Runs with zero API keys and zero external network calls using deterministic fixtures.
          Switch between <strong>Bengaluru (Indiranagar)</strong> and{" "}
          <strong>Delhi (RK Puram)</strong> or test any regional AQI standard below.
        </p>
      </section>

      <AirDashboard
        mode="demo"
        initialAir={initialAir}
        initialForecast={initialForecast}
      />
    </div>
  );
}
