import { roundFixed } from "@/lib/integrity/canonical-json";
import type { ConfidenceLevel } from "@/lib/sources/qc";
import { getLocalTimeParts, type LocalTimeParts } from "./timezone";
import type { EvidenceStat } from "./types";

export type FocusWindowPreset = "school_hours" | "morning_commute" | "custom";
export type FocusWindowDayFilter = "all" | "weekdays" | "weekends";

export interface FocusWindowInput {
  preset: "all_hours" | FocusWindowPreset;
  startHour?: number;
  endHour?: number;
  days?: FocusWindowDayFilter;
}

export interface FocusWindowConfig {
  preset: FocusWindowPreset;
  label: string;
  startHour: number;
  endHour: number;
  days: FocusWindowDayFilter;
}

export interface FocusWindowSummary {
  config: FocusWindowConfig;
  timezone: string;
  status: "ready" | "insufficient_data";
  refusalReason: string | null;
  guidanceToCollectMore: string | null;
  expectedHours: number;
  observedHours: number;
  activeDaysCount: number;
  pm25CompletenessPct: number;
  overallCompletenessPct: number;
  pm25Mean: EvidenceStat;
  pm25P90: EvidenceStat;
  pm25Max: EvidenceStat;
  pm10Mean: EvidenceStat;
  no2Mean: EvidenceStat;
  exceedanceHoursWhoPm25: EvidenceStat;
  percentExceedingWhoPm25: EvidenceStat;
  exceedanceHoursRegionalPm25: EvidenceStat;
}

const SLICE_COMPLETENESS_THRESHOLD_PCT = 70;

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

function dayFilterLabel(days: FocusWindowDayFilter): string {
  switch (days) {
    case "weekdays":
      return "Weekdays";
    case "weekends":
      return "Weekends";
    default:
      return "All Days";
  }
}

/**
 * Normalizes a user-supplied Focus Window input into a canonical `FocusWindowConfig`,
 * returning `undefined` when `preset` is `"all_hours"` or omitted.
 */
export function normalizeFocusWindow(
  input?: FocusWindowInput | null
): FocusWindowConfig | undefined {
  if (!input || input.preset === "all_hours") {
    return undefined;
  }

  if (input.preset === "school_hours") {
    return {
      preset: "school_hours",
      label: "School Hours (08:00-15:00 Weekdays)",
      startHour: 8,
      endHour: 15,
      days: "weekdays",
    };
  }

  if (input.preset === "morning_commute") {
    return {
      preset: "morning_commute",
      label: "Morning Commute (07:00-10:00 All Days)",
      startHour: 7,
      endHour: 10,
      days: "all",
    };
  }

  const startHour = input.startHour;
  const endHour = input.endHour;
  const days: FocusWindowDayFilter = input.days ?? "all";

  if (
    startHour === undefined ||
    endHour === undefined ||
    !Number.isInteger(startHour) ||
    !Number.isInteger(endHour) ||
    startHour < 0 ||
    startHour > 23 ||
    endHour < 1 ||
    endHour > 24 ||
    startHour >= endHour
  ) {
    throw new RangeError(
      "Custom focus window requires integer hours with 0 <= startHour < endHour <= 24."
    );
  }

  return {
    preset: "custom",
    label: `Custom Window (${formatHour(startHour)}-${formatHour(endHour)} ${dayFilterLabel(days)})`,
    startHour,
    endHour,
    days,
  };
}

/**
 * Returns true when local calendar time falls inside the half-open `[startHour, endHour)`
 * interval and matches the focus window's day-of-week filter.
 */
export function matchesFocusWindow(localParts: LocalTimeParts, fw: FocusWindowConfig): boolean {
  if (fw.days === "weekdays" && !localParts.isWeekday) {
    return false;
  }
  if (fw.days === "weekends" && localParts.isWeekday) {
    return false;
  }
  return localParts.localHour >= fw.startHour && localParts.localHour < fw.endHour;
}

/**
 * Deterministically counts expected hourly slots inside the Focus Window across
 * `[startDate 00:00Z .. endDate 23:00Z]` in the report's stored timezone.
 */
export function countExpectedFocusWindowHours(
  startDate: string,
  endDate: string,
  timeZone: string,
  fw: FocusWindowConfig
): number {
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T23:00:00.000Z`);
  let expected = 0;

  for (let tsMs = startMs; tsMs <= endMs; tsMs += 3_600_000) {
    const lp = getLocalTimeParts(new Date(tsMs).toISOString(), timeZone);
    if (matchesFocusWindow(lp, fw)) {
      expected += 1;
    }
  }
  return expected;
}

function makeSliceStat(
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
  return values.reduce((acc, v) => acc + v, 0) / values.length;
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

export interface ComputeFocusWindowInput {
  config: FocusWindowConfig;
  startDate: string;
  endDate: string;
  timezone: string;
  localParts: ReadonlyArray<LocalTimeParts>;
  cleanPm25: ReadonlyArray<number | null>;
  cleanPm10: ReadonlyArray<number | null>;
  cleanNo2: ReadonlyArray<number | null>;
  cleanO3: ReadonlyArray<number | null>;
  cleanSo2: ReadonlyArray<number | null>;
  cleanCo: ReadonlyArray<number | null>;
  whoPm25LimitUgM3: number;
  regionalPm25LimitUgM3: number | null;
  sources: string[];
  isDemo: boolean;
}

/**
 * Computes deterministic exposure statistics and per-slice completeness checks
 * strictly inside the configured Focus Window in the report's stored timezone.
 */
export function computeFocusWindowSummary(input: ComputeFocusWindowInput): FocusWindowSummary {
  const expectedHours = countExpectedFocusWindowHours(
    input.startDate,
    input.endDate,
    input.timezone,
    input.config
  );

  const pm25Vals: number[] = [];
  const pm10Vals: number[] = [];
  const no2Vals: number[] = [];
  const o3Vals: number[] = [];
  const so2Vals: number[] = [];
  const coVals: number[] = [];
  const activeDates = new Set<string>();
  let observedHours = 0;

  for (let i = 0; i < input.localParts.length; i++) {
    const lp = input.localParts[i];
    if (!lp || !matchesFocusWindow(lp, input.config)) {
      continue;
    }

    const vPm25 = input.cleanPm25[i] ?? null;
    const vPm10 = input.cleanPm10[i] ?? null;
    const vNo2 = input.cleanNo2[i] ?? null;
    const vO3 = input.cleanO3[i] ?? null;
    const vSo2 = input.cleanSo2[i] ?? null;
    const vCo = input.cleanCo[i] ?? null;

    if (
      vPm25 !== null ||
      vPm10 !== null ||
      vNo2 !== null ||
      vO3 !== null ||
      vSo2 !== null ||
      vCo !== null
    ) {
      observedHours += 1;
      activeDates.add(lp.localDate);
    }

    if (vPm25 !== null) pm25Vals.push(vPm25);
    if (vPm10 !== null) pm10Vals.push(vPm10);
    if (vNo2 !== null) no2Vals.push(vNo2);
    if (vO3 !== null) o3Vals.push(vO3);
    if (vSo2 !== null) so2Vals.push(vSo2);
    if (vCo !== null) coVals.push(vCo);
  }

  const pct = (count: number): number =>
    expectedHours > 0 ? roundFixed(Math.min(100, (count / expectedHours) * 100), 1) : 0;

  const pm25CompletenessPct = pct(pm25Vals.length);
  const pm10CompletenessPct = pct(pm10Vals.length);
  const no2CompletenessPct = pct(no2Vals.length);
  const overallCompletenessPct = roundFixed(
    (pm25CompletenessPct +
      pm10CompletenessPct +
      no2CompletenessPct +
      pct(o3Vals.length) +
      pct(so2Vals.length) +
      pct(coVals.length)) /
      6,
    1
  );

  const meetsSliceGate =
    expectedHours > 0 &&
    pm25CompletenessPct >= SLICE_COMPLETENESS_THRESHOLD_PCT &&
    overallCompletenessPct >= SLICE_COMPLETENESS_THRESHOLD_PCT;

  const confidence: ConfidenceLevel = input.isDemo || !meetsSliceGate ? "Low" : "Medium";

  if (!meetsSliceGate) {
    const refusalReason =
      expectedHours === 0
        ? `Focus Window "${input.config.label}" has 0 scheduled hours in ${input.startDate} to ${input.endDate} (${input.timezone}).`
        : `Insufficient Focus Window completeness (${pm25CompletenessPct}% PM2.5, ${overallCompletenessPct}% overall across ${expectedHours} scheduled slice hours). BreatheTrace requires at least 70.0% coverage inside the slice before making window claims.`;

    const empty = (unit: string, n: number, comp: number) =>
      makeSliceStat(null, unit, n, comp, input.sources, "Low");

    return {
      config: input.config,
      timezone: input.timezone,
      status: "insufficient_data",
      refusalReason,
      guidanceToCollectMore:
        "Expand the date range across more matching days (for example, include at least one full Monday-Friday week for School Hours) or switch to All Hours.",
      expectedHours,
      observedHours,
      activeDaysCount: activeDates.size,
      pm25CompletenessPct,
      overallCompletenessPct,
      pm25Mean: empty("ug/m3", pm25Vals.length, pm25CompletenessPct),
      pm25P90: empty("ug/m3", pm25Vals.length, pm25CompletenessPct),
      pm25Max: empty("ug/m3", pm25Vals.length, pm25CompletenessPct),
      pm10Mean: empty("ug/m3", pm10Vals.length, pm10CompletenessPct),
      no2Mean: empty("ug/m3", no2Vals.length, no2CompletenessPct),
      exceedanceHoursWhoPm25: empty("hours", pm25Vals.length, pm25CompletenessPct),
      percentExceedingWhoPm25: empty("%", pm25Vals.length, pm25CompletenessPct),
      exceedanceHoursRegionalPm25: empty("hours", pm25Vals.length, pm25CompletenessPct),
    };
  }

  const sortedPm25 = [...pm25Vals].sort((a, b) => a - b);
  const excWho = pm25Vals.filter((v) => v > input.whoPm25LimitUgM3).length;
  const pctExcWho = pm25Vals.length > 0 ? (excWho / pm25Vals.length) * 100 : 0;
  const excRegional =
    input.regionalPm25LimitUgM3 !== null
      ? pm25Vals.filter((v) => v > input.regionalPm25LimitUgM3!).length
      : null;

  return {
    config: input.config,
    timezone: input.timezone,
    status: "ready",
    refusalReason: null,
    guidanceToCollectMore: null,
    expectedHours,
    observedHours,
    activeDaysCount: activeDates.size,
    pm25CompletenessPct,
    overallCompletenessPct,
    pm25Mean: makeSliceStat(
      meanOf(pm25Vals),
      "ug/m3",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence
    ),
    pm25P90: makeSliceStat(
      percentileOf(sortedPm25, 90),
      "ug/m3",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence
    ),
    pm25Max: makeSliceStat(
      sortedPm25[sortedPm25.length - 1] ?? null,
      "ug/m3",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence
    ),
    pm10Mean: makeSliceStat(
      meanOf(pm10Vals),
      "ug/m3",
      pm10Vals.length,
      pm10CompletenessPct,
      input.sources,
      confidence
    ),
    no2Mean: makeSliceStat(
      meanOf(no2Vals),
      "ug/m3",
      no2Vals.length,
      no2CompletenessPct,
      input.sources,
      confidence
    ),
    exceedanceHoursWhoPm25: makeSliceStat(
      excWho,
      "hours",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence,
      0
    ),
    percentExceedingWhoPm25: makeSliceStat(
      pctExcWho,
      "%",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence,
      1
    ),
    exceedanceHoursRegionalPm25: makeSliceStat(
      excRegional,
      "hours",
      pm25Vals.length,
      pm25CompletenessPct,
      input.sources,
      confidence,
      0
    ),
  };
}
