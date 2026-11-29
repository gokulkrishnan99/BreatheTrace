import { assertNeutralText } from "./sanitize";
import type {
  DraftedLetter,
  EvidenceComputedResult,
  EvidenceSnapshot,
  ReportPurpose,
} from "./types";

const PURPOSE_RECIPIENT: Record<ReportPurpose, string> = {
  school: "School Administration / Municipal Education & Pollution Control Office",
  neighbourhood: "Municipal Ward Office / State Pollution Control Board",
  workplace: "Facility Safety Officer / Local Environmental Health Authority",
};

const PURPOSE_FRAMING: Record<ReportPurpose, string> = {
  school: "air quality conditions around school grounds during the reviewed period",
  neighbourhood: "ambient air quality conditions in our residential neighbourhood",
  workplace: "ambient air quality conditions affecting outdoor and commuter exposure at this workplace",
};

/**
 * Generates a neutral, constructive authority letter solely from verified structured statistics.
 * Uses hedged language ("model estimates indicate", "patterns are consistent with"), never names
 * private entities or individuals, and always embeds the mandatory limitations paragraph.
 */
export function draftNeutralAuthorityLetter(
  snapshot: EvidenceSnapshot,
  computed: Pick<
    EvidenceComputedResult,
    | "summaryMetrics"
    | "exceedanceTable"
    | "worstDays"
    | "overallCompletenessPct"
    | "focusWindowSummary"
    | "limitations"
  >
): DraftedLetter {
  const recipientRole = PURPOSE_RECIPIENT[snapshot.purpose];
  const framing = PURPOSE_FRAMING[snapshot.purpose];
  const pm25Mean = computed.summaryMetrics.pm25Mean.value;
  const pm25P90 = computed.summaryMetrics.pm25P90.value;
  const pm25Max = computed.summaryMetrics.pm25Max.value;

  const whoPm25Row = computed.exceedanceTable.find(
    (row) => row.standardId === "who-2021" && row.pollutant === "pm2_5" && row.averagingPeriod === "24h"
  );
  const natPm25Row = computed.exceedanceTable.find(
    (row) => row.standardId !== "who-2021" && row.pollutant === "pm2_5" && row.averagingPeriod === "24h"
  );

  const demoPrefix = snapshot.isDemo
    ? `[${snapshot.demoNotice ?? "Illustrative demo data, not real measurements"} — template preview only]\n\n`
    : "";

  const contextSentence = snapshot.optionalContextNote
    ? `Local context noted by the community: ${snapshot.optionalContextNote}.\n\n`
    : "";

  const whoSentence = whoPm25Row
    ? `Daily PM2.5 estimates exceeded the WHO 2021 24-hour guideline (${whoPm25Row.limit} ${whoPm25Row.unit}) on ${whoPm25Row.exceedanceDays.value ?? 0} day(s) and during ${whoPm25Row.exceedanceHours.value ?? 0} hourly interval(s) (${whoPm25Row.percentExceedingHours.value ?? 0}% of valid hours).`
    : "";

  const natSentence = natPm25Row
    ? ` Against the ${natPm25Row.standardName} 24-hour standard (${natPm25Row.limit} ${natPm25Row.unit}), ${natPm25Row.exceedanceDays.value ?? 0} day(s) exceeded the threshold.`
    : "";

  const worstDay = computed.worstDays[0];
  const worstDaySentence = worstDay
    ? ` The highest daily mean PM2.5 estimate occurred on ${worstDay.localDate} (${worstDay.pm25Mean.value ?? "N/A"} ug/m3 daily mean; peak ${worstDay.pm25Max.value ?? "N/A"} ug/m3).`
    : "";

  const fw = computed.focusWindowSummary;
  const focusWindowSentence = fw
    ? fw.status === "ready"
      ? `During the selected focus window (${fw.config.label}, ${fw.timezone}, completeness ${fw.pm25CompletenessPct}% across ${fw.observedHours}/${fw.expectedHours} hours), PM2.5 estimates averaged ${fw.pm25Mean.value ?? "N/A"} ug/m3 (P90: ${fw.pm25P90.value ?? "N/A"} ug/m3, peak: ${fw.pm25Max.value ?? "N/A"} ug/m3), exceeding the WHO 2021 24-hour guideline level during ${fw.exceedanceHoursWhoPm25.value ?? 0} slice hour(s) (${fw.percentExceedingWhoPm25.value ?? 0}%).`
      : `Focus window slice note (${fw.config.label}, ${fw.timezone}): ${fw.refusalReason ?? "Slice completeness fell below 70%."}`
    : "";

  const subject = `Request for Air Quality Review and Monitoring Support: ${snapshot.location.label} (${snapshot.period.startDate} to ${snapshot.period.endDate})`;

  const bodyMarkdown = [
    `${demoPrefix}To: ${recipientRole}`,
    `Subject: ${subject}`,
    "",
    "Dear Sir or Madam,",
    "",
    `We are sharing this structured environmental summary regarding ${framing} near ${snapshot.location.label} (grid cell ${snapshot.location.cellId}, ${snapshot.location.lat.toFixed(2)}, ${snapshot.location.lon.toFixed(2)}) for the period ${snapshot.period.startDate} to ${snapshot.period.endDate} (${snapshot.period.timezone}).`,
    "",
    contextSentence +
      `Available atmospheric model estimates (completeness: ${computed.overallCompletenessPct}%) indicate a period mean PM2.5 of ${pm25Mean ?? "N/A"} ug/m3, a 90th-percentile hourly level of ${pm25P90 ?? "N/A"} ug/m3, and a peak hourly estimate of ${pm25Max ?? "N/A"} ug/m3. ${whoSentence}${natSentence}${worstDaySentence}`,
    focusWindowSentence,
    "",
    "These patterns are consistent with elevated fine-particulate exposure that may warrant local verification and precautionary mitigation measures (such as dust suppression, traffic-flow management near sensitive hours, or temporary siting of an official reference monitor).",
    "",
    `Limitations and Methodology: ${computed.limitations}`,
    "",
    "We respectfully request that your office review these figures, share any nearby official station readings for the same dates, and advise on practical steps to improve air quality monitoring and protection for the community.",
    "",
    "Sincerely,",
    "Community / Civic Evidence Representative",
  ]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n");

  assertNeutralText(subject);
  assertNeutralText(bodyMarkdown);

  return {
    subject,
    recipientRole,
    bodyMarkdown,
    limitationsParagraph: computed.limitations,
  };
}
