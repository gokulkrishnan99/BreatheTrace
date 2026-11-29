export const DEFAULT_REPORT_TIMEZONE = "Asia/Kolkata";

export interface LocalTimeParts {
  localDate: string;
  localHour: number;
  weekdayKey: string;
  isWeekday: boolean;
}

const WEEKEND_KEYS = new Set(["Sat", "Sun"]);

/**
 * Validates an IANA time zone name using `Intl.DateTimeFormat`, falling back to
 * `Asia/Kolkata` when omitted or throwing a `RangeError` when invalid.
 */
export function normalizeReportTimezone(timeZone?: string | null): string {
  const candidate = timeZone?.trim() || DEFAULT_REPORT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    throw new RangeError(`Invalid IANA timezone: "${candidate}".`);
  }
}

/**
 * Converts a UTC ISO timestamp deterministically into local calendar date, hour (0–23),
 * and weekday classification in the report's stated timezone.
 */
export function getLocalTimeParts(utcIso: string, timeZone: string): LocalTimeParts {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid UTC timestamp: "${utcIso}".`);
  }

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const year = map.year ?? "1970";
  const month = map.month ?? "01";
  const day = map.day ?? "01";
  const rawHour = Number(map.hour ?? "0");
  const localHour = rawHour === 24 ? 0 : rawHour;
  const weekdayKey = map.weekday ?? "Mon";

  return {
    localDate: `${year}-${month}-${day}`,
    localHour,
    weekdayKey,
    isWeekday: !WEEKEND_KEYS.has(weekdayKey),
  };
}
