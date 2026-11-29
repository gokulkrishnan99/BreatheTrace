import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function HomePage() {
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <Badge variant="secondary">Step 2a · Scaffold Ready</Badge>
        <h1 className="text-3xl font-bold tracking-tight">
          Verifiable air-quality evidence for your community
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          BreatheTrace is being built incrementally for Attempt 1. Every concentration, index, and
          evidence statistic will display its source, freshness, and confidence level without
          requiring a login.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Health &amp; Readiness</CardTitle>
            <CardDescription>Sanitized service configuration status</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Check{" "}
            <a className="font-medium text-primary underline underline-offset-4" href="/api/health">
              /api/health
            </a>{" "}
            to inspect zero-key or configured upstream status.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Standards Schema &amp; Templates</CardTitle>
            <CardDescription>Data-driven regulatory thresholds</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Schema-validated templates are initialized in <code>data/standards/*.json</code> with{" "}
            <code>verify before release</code> status pending official-source verification.
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
