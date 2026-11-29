import { EvidenceWizard } from "@/components/report/EvidenceWizard";
import { isPersistenceConfigured } from "@/lib/storage";
import type { RegionalStandardId } from "@/lib/standards";

export const dynamic = "force-dynamic";

interface NewReportPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function pickString(val: string | string[] | undefined, fallback: string): string {
  if (typeof val === "string" && val.trim().length > 0) {
    return val.trim();
  }
  return fallback;
}

export default async function NewReportPage({ searchParams }: NewReportPageProps) {
  const params = await searchParams;
  const persistenceConfigured = isPersistenceConfigured();
  const initialLat = Number(pickString(params.lat, "12.97")) || 12.97;
  const initialLon = Number(pickString(params.lon, "77.64")) || 77.64;
  const initialLabel = pickString(params.label, "Bengaluru (Indiranagar)");
  const stdRaw = pickString(params.standard, "in-naqi");
  const initialStandard: RegionalStandardId =
    stdRaw === "us-aqi" || stdRaw === "eu-aqi" ? stdRaw : "in-naqi";
  const initialMode = pickString(params.mode, "live") === "demo" ? "demo" : "live";

  return (
    <div className="space-y-6">
      <section className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Build Civic Evidence Pack
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Freeze up to 90 days of hourly air quality estimates into a SHA-256 verifiable report,
          3-page PDF, and neutral letter.
        </p>
      </section>

      <EvidenceWizard
        persistenceConfigured={persistenceConfigured}
        initialLat={initialLat}
        initialLon={initialLon}
        initialLabel={initialLabel}
        initialStandard={initialStandard}
        initialMode={initialMode}
      />
    </div>
  );
}
