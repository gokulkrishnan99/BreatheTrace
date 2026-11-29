import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAllStandards } from "@/lib/standards";

export default function MethodPage() {
  const standards = getAllStandards();

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Methodology, Sources &amp; Limitations
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          BreatheTrace is built around radical transparency: every concentration, index, and
          evidence statistic exposes its upstream source, timestamp freshness, and confidence level.
        </p>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>1. Data Sources &amp; Licences (Attempt 1)</CardTitle>
          <CardDescription>Open-access baseline feeds requiring zero API keys</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong className="text-foreground">Open-Meteo Air Quality API:</strong> Hourly and
              current CAMS/ECMWF atmospheric model estimates (PM2.5, PM10, NO₂, O₃, SO₂, CO in
              µg/m³). Because Attempt 1 uses model estimates without ground-station bias correction,
              live fresh model outputs are capped at <strong>Medium</strong> confidence.
            </li>
            <li>
              <strong className="text-foreground">Open-Meteo Geocoding API:</strong> Place-name
              search with cached coordinates rounded to 2 decimal places (~1.1 km cell). Manual{" "}
              <code>lat, lon</code> input always works even if the geocoder is unavailable.
            </li>
            <li>
              <strong className="text-foreground">Demo Mode Fixtures:</strong> Deterministic
              synthetic profiles for Bengaluru (Indiranagar) and Delhi (RK Puram), always marked{" "}
              <em>&quot;Illustrative demo data, not real measurements&quot;</em> with{" "}
              <strong>Low</strong> confidence.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Regulatory &amp; Guideline Standards Loaded From Data Files</CardTitle>
          <CardDescription>
            Thresholds are stored in versioned JSON files under <code>data/standards/</code>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Standard</th>
                  <th className="py-2 pr-3">Authority</th>
                  <th className="py-2 pr-3">Version</th>
                  <th className="py-2 pr-3">Retrieved</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Official Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {standards.map((std) => (
                  <tr key={std.id}>
                    <td className="py-2 pr-3 font-medium text-foreground">{std.name}</td>
                    <td className="py-2 pr-3">{std.authority}</td>
                    <td className="py-2 pr-3">{std.version ?? "—"}</td>
                    <td className="py-2 pr-3">{std.retrievedAt ?? "—"}</td>
                    <td className="py-2 pr-3">{std.verificationStatus}</td>
                    <td className="py-2">
                      {std.source_url ? (
                        <a
                          href={std.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline underline-offset-2"
                        >
                          Official link
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Formulas, Quality Control &amp; Confidence</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">AQI Calculation:</strong> Piecewise-linear
            interpolation (India NAQI &amp; US EPA AQI) or discrete concentration bands (EEA EAQI),
            taking the maximum pollutant sub-index as the overall AQI and dominant pollutant. Gas
            mass/volume conversions use standard reference conditions (25 °C, 1 atm, 24.45 L/mol).
          </p>
          <p>
            <strong className="text-foreground">48-Hour Uncertainty Band:</strong> Analytical
            model uncertainty envelope widens linearly from ±15% at hour 0 to ±35% at hour 48
            (minimum ±2 µg/m³ for PM2.5).
          </p>
          <p>
            <strong className="text-foreground">Quality Control &amp; Completeness:</strong>{" "}
            Negative concentrations are rejected, extreme uncorroborated spikes (&gt;1000 µg/m³;
            &gt;50000 µg/m³ for CO) and stuck runs (&gt;6 identical non-zero hours) are flagged, and
            snapshots older than 3 hours are marked <strong>Stale</strong> with{" "}
            <strong>Low</strong> confidence. Historical evidence reports require at least{" "}
            <strong>70%</strong> data completeness before summarizing exceedances.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>4. Limitations, Privacy &amp; Disclaimer</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            BreatheTrace requires no login and stores no personally identifiable information. Personal
            health sensitivity settings remain exclusively inside your browser&apos;s{" "}
            <code>localStorage</code>. Coordinates are rounded to 2 decimal places (~1.1 km) before
            caching.
          </p>
          <p className="font-medium text-foreground">
            Evidence packs and summaries support—never replace—official regulatory monitoring,
            clinical diagnosis, or legal advice.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
