import { roundFixed } from "@/lib/integrity/canonical-json";
import { EVIDENCE_ALGO_VERSION } from "@/lib/integrity/hash";
import { roundCoordToGrid } from "@/lib/cache";
import { flagStuckSeries, qcConcentration, type ConfidenceLevel } from "@/lib/sources/qc";
import {
  getAllStandards,
  getStandard,
  type PollutantCode,
  type RegionalStandardId,
} from "@/lib/standards";
import {
  computeFocusWindowSummary,
  normalizeFocusWindow,
  type FocusWindowInput,
  type FocusWindowSummary,
} from "./focus-window";
import { draftNeutralAuthorityLetter } from "./letter";
import { sanitizeContextNote } from "./sanitize";
import { getLocalTimeParts, normalizeReportTimezone } from "./timezone";
import type {
  DiurnalBucket,
  EvidenceComputedResult,
  EvidenceSnapshot,
  EvidenceStat,
  ExceedanceRow,
  FrozenHourlyRecord,
  FrozenThreshold,
  ReportPurpose,
  WeekdayBucket,
  WorstDayRow,
} from "./types";

const COMPLETENESS_THRESHOLD_PCT = 70;
const POLLUTANTS: ReadonlyArray<PollutantCode> = ["pm2_5", "pm10", "no2", "o3", "so2", "co"];

export interface BuildSnapshotInput {
  lat: number;
  lon: number;
  locationLabel: string;
  startDate: string;
  endDate: string;
  timezone?: string | null;
  purpose: ReportPurpose;
  standardId: RegionalStandardId;
  focusWindow?: FocusWindowInput | null;
  optionalContextNote?: string | null;
  sourceLabels: string[];
  isDemo: boolean;
  demoNotice: string | null;
  capturedAt: string;
  hourlySeries: FrozenHourlyRecord[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseExpectedHours(startDate: string, endDate: string): number {
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    throw new RangeError("startDate and endDate must be formatted as YYYY-MM-DD.");
  }
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
    throw new RangeError("Invalid report period: startDate must be on or before endDate.");
  }
  const days = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (days > 90) {
    throw new RangeError("Evidence Pack period cannot exceed 90 days in Attempt 1.");
  }
  return days * 24;
}

function roundOptional(val: number | null | undefined): number | null {
  if (val === null || val === undefined || !Number.isFinite(val) || val < 0) {
    return null;
  }
  return roundFixed(val, 2);
}

/**
 * Freezes exact inputs into a canonical-ready `EvidenceSnapshot` with deterministic sorting,
 * rounded coordinates (~1 km), UTC ISO timestamps, and frozen standards metadata.
 */
export function buildEvidenceSnapshot(input: BuildSnapshotInput): EvidenceSnapshot {
  parseExpectedHours(input.startDate, input.endDate);
  const cell = roundCoordToGrid(input.lat, input.lon);
  const timezone = normalizeReportTimezone(input.timezone);
  const focusWindow = normalizeFocusWindow(input.focusWindow);
  const sanitizedNote = sanitizeContextNote(input.optionalContextNote);
  const capturedDate = new Date(input.capturedAt);
  if (Number.isNaN(capturedDate.getTime())) {
    throw new RangeError(`Invalid capturedAt timestamp: "${input.capturedAt}".`);
  }

  const normalizedSeries: FrozenHourlyRecord[] = [...input.hourlySeries]
    .map((row) => ({
      ts: new Date(row.ts).toISOString(),
      pm2_5: roundOptional(row.pm2_5),
      pm10: roundOptional(row.pm10),
      no2: roundOptional(row.no2),
      o3: roundOptional(row.o3),
      so2: roundOptional(row.so2),
      co: roundOptional(row.co),
    }))
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));

  const standardsUsed = getAllStandards()
    .filter((s) => s.id === "who-2021" || s.id === input.standardId)
    .map((s) => ({
      id: s.id,
      version: s.version,
      source_url: s.source_url,
      retrievedAt: s.retrievedAt,
      verificationStatus: s.verificationStatus,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const thresholdsUsed: FrozenThreshold[] = [];
  for (const stdId of ["who-2021", input.standardId] as const) {
    const std = getStandard(stdId);
    const list =
      std.kind === "guideline" ? std.thresholds : std.kind === "aqi-linear" ? std.thresholds ?? [] : [];
    for (const t of list) {
      if (t.limit !== null && (t.averagingPeriod === "24h" || t.averagingPeriod === "8h" || t.averagingPeriod === "1h")) {
        thresholdsUsed.push({
          standardId: std.id,
          standardName: std.shortName,
          pollutant: t.pollutant,
          averagingPeriod: t.averagingPeriod,
          unit: t.unit,
          limit: roundFixed(t.limit, 4),
        });
      }
    }
  }
  thresholdsUsed.sort((a, b) => {
    const ka = `${a.standardId}|${a.pollutant}|${a.averagingPeriod}`;
    const kb = `${b.standardId}|${b.pollutant}|${b.averagingPeriod}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const sourceLabels = Array.from(new Set(input.sourceLabels.map((s) => s.trim()).filter(Boolean))).sort(
    (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  );

  return {
    snapshotVersion: "1.0.0",
    capturedAt: capturedDate.toISOString(),
    isDemo: input.isDemo,
    demoNotice: input.isDemo
      ? (input.demoNotice ?? "Illustrative demo data, not real measurements")
      : null,
    location: {
      lat: cell.lat,
      lon: cell.lon,
      cellId: cell.cellId,
      label: input.locationLabel.trim() || `${cell.lat.toFixed(2)}, ${cell.lon.toFixed(2)}`,
    },
    period: {
      startDate: input.startDate,
      endDate: input.endDate,
      timezone,
    },
    purpose: input.purpose,
    standardId: input.standardId,
    ...(focusWindow ? { focusWindow } : {}),
    optionalContextNote: sanitizedNote,
    sourceLabels,
    standardsUsed,
    thresholdsUsed,
    hourlySeries: normalizedSeries,
  };
}

function makeStat(
  value: number | null,
  unit: string,
  n: number,
  completeness: number,
  sources: string[],
  confidence: ConfidenceLevel,
  decimals = 2
): EvidenceStat {
  return {
    value: value === null ? null : roundFixed(value, decimals),
    unit,
    n,
    completeness: roundFixed(completeness, 1),
    sources,
    confidence,
  };
}

function meanOf(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) {
    return null;
  }
  const sum = values.reduce((acc, v) => acc + v, 0);
  return sum / values.length;
}

function percentileOf(sortedAsc: ReadonlyArray<number>, p: number): number | null {
  if (sortedAsc.length === 0) {
    return null;
  }
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  );
  return sortedAsc[idx] ?? null;
}

function maxOf(sortedAsc: ReadonlyArray<number>): number | null {
  if (sortedAsc.length === 0) {
    return null;
  }
  return sortedAsc[sortedAsc.length - 1] ?? null;
}

/**
 * Computes deterministic, snapshot-only Evidence Pack statistics, exceedance tables,
 * diurnal/weekday profiles in the snapshot's timezone, worst 5 days, limitations, and letter.
 * Refuses to make exposure claims if completeness is below 70%.
 */
export function computeEvidenceReport(snapshot: EvidenceSnapshot): EvidenceComputedResult {
  const expectedHours = parseExpectedHours(snapshot.period.startDate, snapshot.period.endDate);
  const sources = [...snapshot.sourceLabels];

  const cleanByPollutant: Record<PollutantCode, Array<number | null>> = {
    pm2_5: [],
    pm10: [],
    no2: [],
    o3: [],
    so2: [],
    co: [],
  };
  const validValuesByPollutant: Record<PollutantCode, number[]> = {
    pm2_5: [],
    pm10: [],
    no2: [],
    o3: [],
    so2: [],
    co: [],
  };

  for (const pollutant of POLLUTANTS) {
    const raw = snapshot.hourlySeries.map((r) => r[pollutant]);
    const stuckMask = flagStuckSeries(raw);
    for (let i = 0; i < raw.length; i++) {
      if (stuckMask[i]) {
        cleanByPollutant[pollutant].push(null);
        continue;
      }
      const qc = qcConcentration(pollutant, raw[i]);
      if (qc.valid && qc.value !== null) {
        cleanByPollutant[pollutant].push(qc.value);
        validValuesByPollutant[pollutant].push(qc.value);
      } else {
        cleanByPollutant[pollutant].push(null);
      }
    }
  }

  const completenessByPollutant = {} as Record<PollutantCode, number>;
  let completenessSum = 0;
  for (const pollutant of POLLUTANTS) {
    const pct = roundFixed(
      Math.min(100, (validValuesByPollutant[pollutant].length / Math.max(1, expectedHours)) * 100),
      1
    );
    completenessByPollutant[pollutant] = pct;
    completenessSum += pct;
  }

  const pm25CompletenessPct = completenessByPollutant.pm2_5;
  const overallCompletenessPct = roundFixed(completenessSum / POLLUTANTS.length, 1);
  const meetsCompleteness =
    pm25CompletenessPct >= COMPLETENESS_THRESHOLD_PCT &&
    overallCompletenessPct >= COMPLETENESS_THRESHOLD_PCT;

  const confidence: ConfidenceLevel = snapshot.isDemo || !meetsCompleteness ? "Low" : "Medium";
  const confidencePlainExplanation = snapshot.isDemo
    ? `${snapshot.demoNotice ?? "Illustrative demo data, not real measurements"} — confidence is Low and figures are strictly for demonstration.`
    : "Attempt 1 data are Open-Meteo/CAMS atmospheric model estimates (~1.1 km grid), not local ground-station measurements; confidence is rated Medium when completeness is at least 70%.";

  const limitations = snapshot.isDemo
    ? `${snapshot.demoNotice ?? "Illustrative demo data, not real measurements"}. In live operation, Attempt 1 uses Open-Meteo/CAMS atmospheric model estimates rather than reference-grade ground monitors, so hyperlocal street-level spikes may differ. This report supports—and does not replace—official regulatory monitoring or clinical/legal determinations.`
    : "Attempt 1 data are derived from Open-Meteo/CAMS atmospheric model estimates on an approximate 1.1 km grid rather than local reference-grade ground-station measurements. Hyperlocal roadside or point-source spikes may not be fully resolved. This evidence supports—and does not replace—official regulatory monitoring, clinical advice, or legal conclusions.";

  const emptyStat = (unit: string, p: PollutantCode): EvidenceStat =>
    makeStat(null, unit, validValuesByPollutant[p].length, completenessByPollutant[p], sources, confidence);

  if (!meetsCompleteness) {
    return {
      algoVersion: EVIDENCE_ALGO_VERSION,
      status: "insufficient_data",
      refusalReason: `Insufficient data completeness (${pm25CompletenessPct}% PM2.5, ${overallCompletenessPct}% overall). BreatheTrace requires at least 70.0% valid coverage before making exposure or exceedance claims.`,
      guidanceToCollectMore:
        "Select a shorter or more recent date window (for example, the past 14–30 days), verify that the location coordinates are valid, or retry once upstream hourly archives finish backfilling.",
      expectedHours,
      pm25CompletenessPct,
      overallCompletenessPct,
      confidence: "Low",
      confidencePlainExplanation,
      sources,
      summaryMetrics: {
        pm25Mean: emptyStat("ug/m3", "pm2_5"),
        pm25P50: emptyStat("ug/m3", "pm2_5"),
        pm25P90: emptyStat("ug/m3", "pm2_5"),
        pm25P95: emptyStat("ug/m3", "pm2_5"),
        pm25Max: emptyStat("ug/m3", "pm2_5"),
        pm10Mean: emptyStat("ug/m3", "pm10"),
        no2Mean: emptyStat("ug/m3", "no2"),
        o3Mean: emptyStat("ug/m3", "o3"),
        so2Mean: emptyStat("ug/m3", "so2"),
        coMean: emptyStat("ug/m3", "co"),
      },
      exceedanceTable: [],
      diurnalProfile: [],
      weekdayProfile: [],
      worstDays: [],
      limitations,
      letter: null,
    };
  }

  const pm25Sorted = [...validValuesByPollutant.pm2_5].sort((a, b) => a - b);
  const summaryMetrics = {
    pm25Mean: makeStat(
      meanOf(validValuesByPollutant.pm2_5),
      "ug/m3",
      validValuesByPollutant.pm2_5.length,
      pm25CompletenessPct,
      sources,
      confidence
    ),
    pm25P50: makeStat(
      percentileOf(pm25Sorted, 50),
      "ug/m3",
      validValuesByPollutant.pm2_5.length,
      pm25CompletenessPct,
      sources,
      confidence
    ),
    pm25P90: makeStat(
      percentileOf(pm25Sorted, 90),
      "ug/m3",
      validValuesByPollutant.pm2_5.length,
      pm25CompletenessPct,
      sources,
      confidence
    ),
    pm25P95: makeStat(
      percentileOf(pm25Sorted, 95),
      "ug/m3",
      validValuesByPollutant.pm2_5.length,
      pm25CompletenessPct,
      sources,
      confidence
    ),
    pm25Max: makeStat(
      maxOf(pm25Sorted),
      "ug/m3",
      validValuesByPollutant.pm2_5.length,
      pm25CompletenessPct,
      sources,
      confidence
    ),
    pm10Mean: makeStat(
      meanOf(validValuesByPollutant.pm10),
      "ug/m3",
      validValuesByPollutant.pm10.length,
      completenessByPollutant.pm10,
      sources,
      confidence
    ),
    no2Mean: makeStat(
      meanOf(validValuesByPollutant.no2),
      "ug/m3",
      validValuesByPollutant.no2.length,
      completenessByPollutant.no2,
      sources,
      confidence
    ),
    o3Mean: makeStat(
      meanOf(validValuesByPollutant.o3),
      "ug/m3",
      validValuesByPollutant.o3.length,
      completenessByPollutant.o3,
      sources,
      confidence
    ),
    so2Mean: makeStat(
      meanOf(validValuesByPollutant.so2),
      "ug/m3",
      validValuesByPollutant.so2.length,
      completenessByPollutant.so2,
      sources,
      confidence
    ),
    coMean: makeStat(
      meanOf(validValuesByPollutant.co),
      "ug/m3",
      validValuesByPollutant.co.length,
      completenessByPollutant.co,
      sources,
      confidence
    ),
  };

  // Precompute local timezone coordinates once per hourly row
  const localParts = snapshot.hourlySeries.map((r) =>
    getLocalTimeParts(r.ts, snapshot.period.timezone)
  );

  // Exceedance table against frozen thresholds
  const exceedanceTable: ExceedanceRow[] = snapshot.thresholdsUsed.map((th) => {
    const cleanVals = cleanByPollutant[th.pollutant];
    const limitUgM3 = th.unit === "mg/m3" ? th.limit * 1000 : th.limit;
    const validVals = validValuesByPollutant[th.pollutant];
    const nValid = validVals.length;
    const comp = completenessByPollutant[th.pollutant];

    let excHours = 0;
    const dayMap = new Map<string, number[]>();

    for (let i = 0; i < cleanVals.length; i++) {
      const val = cleanVals[i];
      const lp = localParts[i];
      if (val === null || val === undefined || !lp) {
        continue;
      }
      if (val > limitUgM3) {
        excHours += 1;
      }
      const list = dayMap.get(lp.localDate) ?? [];
      list.push(val);
      dayMap.set(lp.localDate, list);
    }

    let excDays = 0;
    for (const dayVals of dayMap.values()) {
      if (th.averagingPeriod === "24h") {
        // Require >=16 valid hours (~67%) or evaluate observed day mean cleanly
        if (dayVals.length >= 16) {
          const dayMean = dayVals.reduce((a, b) => a + b, 0) / dayVals.length;
          if (dayMean > limitUgM3) {
            excDays += 1;
          }
        }
      } else {
        if (dayVals.some((v) => v > limitUgM3)) {
          excDays += 1;
        }
      }
    }

    const pctExcHours = nValid > 0 ? (excHours / nValid) * 100 : 0;
    const rawMeanUg = meanOf(validVals);
    const displayMean =
      rawMeanUg === null ? null : th.unit === "mg/m3" ? rawMeanUg / 1000 : rawMeanUg;

    return {
      standardId: th.standardId,
      standardName: th.standardName,
      pollutant: th.pollutant,
      averagingPeriod: th.averagingPeriod,
      limit: th.limit,
      unit: th.unit,
      exceedanceHours: makeStat(excHours, "hours", nValid, comp, sources, confidence, 0),
      exceedanceDays: makeStat(excDays, "days", dayMap.size, comp, sources, confidence, 0),
      percentExceedingHours: makeStat(pctExcHours, "%", nValid, comp, sources, confidence, 1),
      periodMean: makeStat(displayMean, th.unit, nValid, comp, sources, confidence, 2),
    };
  });

  // Diurnal profile (0..23 in report timezone)
  const diurnalBuckets = Array.from({ length: 24 }, () => ({
    pm2_5: [] as number[],
    pm10: [] as number[],
    no2: [] as number[],
  }));

  const weekdayGroups: Record<"weekday" | "weekend", { pm2_5: number[]; pm10: number[]; no2: number[] }> = {
    weekday: { pm2_5: [], pm10: [], no2: [] },
    weekend: { pm2_5: [], pm10: [], no2: [] },
  };

  const dailyBuckets = new Map<
    string,
    { pm2_5: number[]; pm10: number[]; hoursObserved: number }
  >();

  for (let i = 0; i < snapshot.hourlySeries.length; i++) {
    const lp = localParts[i]!;
    const pm25 = cleanByPollutant.pm2_5[i] ?? null;
    const pm10 = cleanByPollutant.pm10[i] ?? null;
    const no2 = cleanByPollutant.no2[i] ?? null;

    const hourBucket = diurnalBuckets[lp.localHour]!;
    const wg = lp.isWeekday ? weekdayGroups.weekday : weekdayGroups.weekend;

    if (pm25 !== null) {
      hourBucket.pm2_5.push(pm25);
      wg.pm2_5.push(pm25);
    }
    if (pm10 !== null) {
      hourBucket.pm10.push(pm10);
      wg.pm10.push(pm10);
    }
    if (no2 !== null) {
      hourBucket.no2.push(no2);
      wg.no2.push(no2);
    }

    const dayEntry = dailyBuckets.get(lp.localDate) ?? {
      pm2_5: [],
      pm10: [],
      hoursObserved: 0,
    };
    if (pm25 !== null) {
      dayEntry.pm2_5.push(pm25);
    }
    if (pm10 !== null) {
      dayEntry.pm10.push(pm10);
    }
    if (pm25 !== null || pm10 !== null || no2 !== null) {
      dayEntry.hoursObserved += 1;
    }
    dailyBuckets.set(lp.localDate, dayEntry);
  }

  const diurnalProfile: DiurnalBucket[] = diurnalBuckets.map((b, hourLocal) => ({
    hourLocal,
    label: `${String(hourLocal).padStart(2, "0")}:00`,
    pm2_5Mean: makeStat(meanOf(b.pm2_5), "ug/m3", b.pm2_5.length, pm25CompletenessPct, sources, confidence),
    pm10Mean: makeStat(meanOf(b.pm10), "ug/m3", b.pm10.length, completenessByPollutant.pm10, sources, confidence),
    no2Mean: makeStat(meanOf(b.no2), "ug/m3", b.no2.length, completenessByPollutant.no2, sources, confidence),
  }));

  const weekdayProfile: WeekdayBucket[] = (["weekday", "weekend"] as const).map((group) => {
    const g = weekdayGroups[group];
    return {
      group,
      label: group === "weekday" ? "Weekdays (Mon–Fri)" : "Weekends (Sat–Sun)",
      pm2_5Mean: makeStat(meanOf(g.pm2_5), "ug/m3", g.pm2_5.length, pm25CompletenessPct, sources, confidence),
      pm10Mean: makeStat(meanOf(g.pm10), "ug/m3", g.pm10.length, completenessByPollutant.pm10, sources, confidence),
      no2Mean: makeStat(meanOf(g.no2), "ug/m3", g.no2.length, completenessByPollutant.no2, sources, confidence),
    };
  });

  const whoPm25Limit =
    snapshot.thresholdsUsed.find(
      (t) => t.standardId === "who-2021" && t.pollutant === "pm2_5" && t.averagingPeriod === "24h"
    )?.limit ?? 15;

  const allDays: WorstDayRow[] = Array.from(dailyBuckets.entries())
    .filter(([, d]) => d.pm2_5.length > 0)
    .map(([localDate, d]) => {
      const sortedPm25 = [...d.pm2_5].sort((a, b) => a - b);
      const dayMean = meanOf(d.pm2_5)!;
      const dayMax = maxOf(sortedPm25)!;
      const dayComp = roundFixed(Math.min(100, (d.pm2_5.length / 24) * 100), 1);
      return {
        localDate,
        pm25Mean: makeStat(dayMean, "ug/m3", d.pm2_5.length, dayComp, sources, confidence),
        pm25Max: makeStat(dayMax, "ug/m3", d.pm2_5.length, dayComp, sources, confidence),
        pm10Mean: makeStat(meanOf(d.pm10), "ug/m3", d.pm10.length, dayComp, sources, confidence),
        hoursObserved: d.hoursObserved,
        exceededWhoPm25: dayMean > whoPm25Limit,
      };
    })
    .sort((a, b) => {
      const meanDiff = (b.pm25Mean.value ?? -1) - (a.pm25Mean.value ?? -1);
      if (meanDiff !== 0) {
        return meanDiff;
      }
      const maxDiff = (b.pm25Max.value ?? -1) - (a.pm25Max.value ?? -1);
      if (maxDiff !== 0) {
        return maxDiff;
      }
      return a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0;
    });

  const worstDays = allDays.slice(0, 5);
  const regionalPm25Limit =
    snapshot.thresholdsUsed.find(
      (t) => t.standardId !== "who-2021" && t.pollutant === "pm2_5" && t.averagingPeriod === "24h"
    )?.limit ?? null;

  const focusWindowSummary: FocusWindowSummary | undefined = snapshot.focusWindow
    ? computeFocusWindowSummary({
        config: snapshot.focusWindow,
        startDate: snapshot.period.startDate,
        endDate: snapshot.period.endDate,
        timezone: snapshot.period.timezone,
        localParts,
        cleanPm25: cleanByPollutant.pm2_5,
        cleanPm10: cleanByPollutant.pm10,
        cleanNo2: cleanByPollutant.no2,
        cleanO3: cleanByPollutant.o3,
        cleanSo2: cleanByPollutant.so2,
        cleanCo: cleanByPollutant.co,
        whoPm25LimitUgM3: whoPm25Limit,
        regionalPm25LimitUgM3: regionalPm25Limit,
        sources,
        isDemo: snapshot.isDemo,
      })
    : undefined;

  const letter = draftNeutralAuthorityLetter(snapshot, {
    summaryMetrics,
    exceedanceTable,
    worstDays,
    overallCompletenessPct,
    limitations,
    ...(focusWindowSummary ? { focusWindowSummary } : {}),
  });

  return {
    algoVersion: EVIDENCE_ALGO_VERSION,
    status: "ready",
    refusalReason: null,
    guidanceToCollectMore: null,
    expectedHours,
    pm25CompletenessPct,
    overallCompletenessPct,
    confidence,
    confidencePlainExplanation,
    sources,
    summaryMetrics,
    exceedanceTable,
    diurnalProfile,
    weekdayProfile,
    worstDays,
    ...(focusWindowSummary ? { focusWindowSummary } : {}),
    limitations,
    letter,
  };
}
