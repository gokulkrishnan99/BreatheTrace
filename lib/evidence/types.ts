import type { ConfidenceLevel } from "@/lib/sources/qc";
import type {
  AveragingPeriod,
  ConcentrationUnit,
  PollutantCode,
  RegionalStandardId,
  StandardId,
  VerificationStatus,
} from "@/lib/standards";
import type { FocusWindowConfig, FocusWindowSummary } from "./focus-window";

export type ReportPurpose = "school" | "neighbourhood" | "workplace";

/**
 * Standard statistical output wrapper required by Section 5 of the spec.
 */
export interface EvidenceStat {
  value: number | null;
  unit: string;
  n: number;
  completeness: number;
  sources: string[];
  confidence: ConfidenceLevel;
}

export interface FrozenThreshold {
  standardId: StandardId;
  standardName: string;
  pollutant: PollutantCode;
  averagingPeriod: AveragingPeriod;
  unit: ConcentrationUnit;
  limit: number;
}

export interface FrozenStandardVersion {
  id: StandardId;
  version: string | null;
  source_url: string | null;
  retrievedAt: string | null;
  verificationStatus: VerificationStatus;
}

export interface FrozenHourlyRecord {
  ts: string;
  pm2_5: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  so2: number | null;
  co: number | null;
}

/**
 * Immutable input snapshot frozen and hashed with SHA-256 for verifiable Evidence Packs.
 */
export interface EvidenceSnapshot {
  snapshotVersion: "1.0.0";
  capturedAt: string;
  isDemo: boolean;
  demoNotice: string | null;
  location: {
    lat: number;
    lon: number;
    cellId: string;
    label: string;
  };
  period: {
    startDate: string;
    endDate: string;
    timezone: string;
  };
  purpose: ReportPurpose;
  standardId: RegionalStandardId;
  focusWindow?: FocusWindowConfig;
  optionalContextNote: string | null;
  sourceLabels: string[];
  standardsUsed: FrozenStandardVersion[];
  thresholdsUsed: FrozenThreshold[];
  hourlySeries: FrozenHourlyRecord[];
}

export interface ExceedanceRow {
  standardId: StandardId;
  standardName: string;
  pollutant: PollutantCode;
  averagingPeriod: AveragingPeriod;
  limit: number;
  unit: ConcentrationUnit;
  exceedanceHours: EvidenceStat;
  exceedanceDays: EvidenceStat;
  percentExceedingHours: EvidenceStat;
  periodMean: EvidenceStat;
}

export interface DiurnalBucket {
  hourLocal: number;
  label: string;
  pm2_5Mean: EvidenceStat;
  pm10Mean: EvidenceStat;
  no2Mean: EvidenceStat;
}

export interface WeekdayBucket {
  group: "weekday" | "weekend";
  label: string;
  pm2_5Mean: EvidenceStat;
  pm10Mean: EvidenceStat;
  no2Mean: EvidenceStat;
}

export interface WorstDayRow {
  localDate: string;
  pm25Mean: EvidenceStat;
  pm25Max: EvidenceStat;
  pm10Mean: EvidenceStat;
  hoursObserved: number;
  exceededWhoPm25: boolean;
}

export interface DraftedLetter {
  subject: string;
  recipientRole: string;
  bodyMarkdown: string;
  limitationsParagraph: string;
}

export interface EvidenceComputedResult {
  algoVersion: string;
  status: "ready" | "insufficient_data";
  refusalReason: string | null;
  guidanceToCollectMore: string | null;
  expectedHours: number;
  pm25CompletenessPct: number;
  overallCompletenessPct: number;
  confidence: ConfidenceLevel;
  confidencePlainExplanation: string;
  sources: string[];
  summaryMetrics: {
    pm25Mean: EvidenceStat;
    pm25P50: EvidenceStat;
    pm25P90: EvidenceStat;
    pm25P95: EvidenceStat;
    pm25Max: EvidenceStat;
    pm10Mean: EvidenceStat;
    no2Mean: EvidenceStat;
    o3Mean: EvidenceStat;
    so2Mean: EvidenceStat;
    coMean: EvidenceStat;
  };
  exceedanceTable: ExceedanceRow[];
  diurnalProfile: DiurnalBucket[];
  weekdayProfile: WeekdayBucket[];
  worstDays: WorstDayRow[];
  focusWindowSummary?: FocusWindowSummary;
  limitations: string;
  letter: DraftedLetter | null;
}

export interface StoredEvidenceReport {
  id: string;
  version: number;
  supersedesId: string | null;
  createdAt: string;
  algoVersion: string;
  sha256: string;
  snapshot: EvidenceSnapshot;
  derivedStats: EvidenceComputedResult;
}
