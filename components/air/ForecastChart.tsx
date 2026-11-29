"use client";

import { Table as TableIcon } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ForecastResponse } from "@/lib/sources/openmeteo";
import type { PollutantCode } from "@/lib/standards";
import { MetricMetadataBadge } from "./MetricMetadataBadge";

interface ForecastChartProps {
  data: ForecastResponse;
}

const POLLUTANT_META: Readonly<
  Record<PollutantCode, { label: string; whoGuideline24hOr8h?: number }>
> = {
  pm2_5: { label: "PM2.5 (µg/m³)", whoGuideline24hOr8h: 15 },
  pm10: { label: "PM10 (µg/m³)", whoGuideline24hOr8h: 45 },
  no2: { label: "NO₂ (µg/m³)", whoGuideline24hOr8h: 25 },
  o3: { label: "O₃ (µg/m³)", whoGuideline24hOr8h: 100 },
  so2: { label: "SO₂ (µg/m³)", whoGuideline24hOr8h: 40 },
  co: { label: "CO (µg/m³)", whoGuideline24hOr8h: 4000 },
};

interface ChartRow {
  hourLabel: string;
  ts: string;
  value: number | null;
  lo: number | null;
  hi: number | null;
  band: [number, number] | null;
  aqi: number | null;
  source: string;
  freshnessLabel: string;
  confidence: string;
}

/**
 * 48-hour forecast chart with colour-blind-safe Okabe-Ito palette, uncertainty band,
 * WHO guideline reference line, and an accessible full data-table toggle.
 */
export function ForecastChart({ data }: ForecastChartProps) {
  const [pollutant, setPollutant] = useState<PollutantCode>("pm2_5");
  const [showTable, setShowTable] = useState(false);

  const chartRows = useMemo<ChartRow[]>(() => {
    return data.points.map((pt) => {
      const reading = pt[pollutant];
      const date = new Date(pt.ts);
      const hourLabel = `${String(date.getUTCHours()).padStart(2, "0")}:00`;
      return {
        hourLabel,
        ts: pt.ts,
        value: reading.value,
        lo: reading.lo,
        hi: reading.hi,
        band: reading.lo !== null && reading.hi !== null ? [reading.lo, reading.hi] : null,
        aqi: pt.aqi,
        source: pt.source,
        freshnessLabel: pt.freshness.label,
        confidence: pt.confidence,
      };
    });
  }, [data.points, pollutant]);

  const meta = POLLUTANT_META[pollutant];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>48-Hour Forecast &amp; Uncertainty Band</CardTitle>
            <CardDescription>{data.uncertaintyNote}</CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="forecast-pollutant" className="sr-only">
              Select forecast pollutant
            </label>
            <select
              id="forecast-pollutant"
              value={pollutant}
              onChange={(e) => setPollutant(e.target.value as PollutantCode)}
              className="h-9 rounded-md border border-border bg-background px-2.5 text-sm"
            >
              {(Object.keys(POLLUTANT_META) as PollutantCode[]).map((code) => (
                <option key={code} value={code}>
                  {POLLUTANT_META[code].label}
                </option>
              ))}
            </select>

            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={showTable}
              onClick={() => setShowTable((prev) => !prev)}
            >
              <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {showTable ? "Hide data table" : "Show data table"}
            </Button>
          </div>
        </div>

        <MetricMetadataBadge
          source={data.source}
          freshness={data.freshness}
          confidence={data.confidence}
          confidenceReason={data.confidenceReason}
        />
      </CardHeader>

      <CardContent className="space-y-4">
        <div
          className="h-72 w-full"
          role="img"
          aria-label={`48-hour ${meta.label} forecast line chart with shaded uncertainty interval`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartRows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="hourLabel" minTickGap={24} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} width={46} />
              <Tooltip
                formatter={(val, name) => {
                  if (Array.isArray(val)) {
                    return [`${val[0]} – ${val[1]} µg/m³`, "Uncertainty band"];
                  }
                  return [`${String(val)} µg/m³`, String(name)];
                }}
                labelFormatter={(_, items) => {
                  const first = items?.[0]?.payload as ChartRow | undefined;
                  return first ? `${first.ts.slice(0, 16).replace("T", " ")} UTC` : "";
                }}
              />
              <Area
                type="monotone"
                dataKey="band"
                name="Uncertainty band"
                stroke="none"
                fill="#56B4E9"
                fillOpacity={0.28}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="value"
                name="Forecast estimate"
                stroke="#0072B2"
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
              {meta.whoGuideline24hOr8h !== undefined && (
                <ReferenceLine
                  y={meta.whoGuideline24hOr8h}
                  stroke="#D55E00"
                  strokeDasharray="6 4"
                  label={{
                    value: `WHO (${meta.whoGuideline24hOr8h})`,
                    position: "insideTopRight",
                    fill: "#D55E00",
                    fontSize: 11,
                  }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <p className="text-xs text-muted-foreground">
          Legend: Solid blue line = central model estimate; shaded sky band = uncertainty interval;
          dashed orange line = WHO 2021 short-term guideline reference.
        </p>

        {showTable && (
          <div className="max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Timestamp (UTC)</th>
                  <th className="px-3 py-2">Estimate</th>
                  <th className="px-3 py-2">Uncertainty [lo–hi]</th>
                  <th className="px-3 py-2">AQI</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Freshness</th>
                  <th className="px-3 py-2">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {chartRows.map((row) => (
                  <tr key={row.ts}>
                    <td className="px-3 py-1.5 font-mono">{row.ts.slice(0, 16).replace("T", " ")}</td>
                    <td className="px-3 py-1.5 font-semibold">
                      {row.value !== null ? `${row.value} µg/m³` : "N/A"}
                    </td>
                    <td className="px-3 py-1.5">
                      {row.lo !== null && row.hi !== null ? `${row.lo} – ${row.hi} µg/m³` : "N/A"}
                    </td>
                    <td className="px-3 py-1.5">{row.aqi ?? "N/A"}</td>
                    <td className="px-3 py-1.5">{row.source}</td>
                    <td className="px-3 py-1.5">{row.freshnessLabel}</td>
                    <td className="px-3 py-1.5">{row.confidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
