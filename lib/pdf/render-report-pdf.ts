import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import type { StoredEvidenceReport } from "@/lib/evidence/types";
import { shortHash } from "@/lib/integrity/hash";

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN = 44;
const CONTENT_W = PAGE_W - MARGIN * 2;

function sanitizePdfText(input: string): string {
  // Helvetica WinAnsi encoding supports basic Latin; replace common Unicode symbols cleanly.
  return input
    .replace(/\u2014|\u2013/g, "-")
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u00B5|\u03BC/g, "u")
    .replace(/\u00B3/g, "3")
    .replace(/\u2082/g, "2")
    .replace(/\u2083/g, "3")
    .replace(/\u00D7/g, "x")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text);
  const paragraphs = clean.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
        }
        current = word;
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function drawLines(
  page: PDFPage,
  lines: string[],
  x: number,
  startY: number,
  font: PDFFont,
  size: number,
  lineHeight: number,
  color = rgb(0.12, 0.16, 0.22),
  minY = 64
): number {
  let y = startY;
  for (const line of lines) {
    if (y < minY) {
      break;
    }
    if (line.length > 0) {
      page.drawText(line, { x, y, size, font, color });
    }
    y -= lineHeight;
  }
  return y;
}

function addChromeToPage(input: {
  page: PDFPage;
  pageNumber: number;
  totalPages: number;
  report: StoredEvidenceReport;
  fontRegular: PDFFont;
  fontBold: PDFFont;
}): void {
  const { page, pageNumber, totalPages, report, fontRegular, fontBold } = input;
  const hashShort = shortHash(report.sha256);

  if (report.snapshot.isDemo) {
    // Diagonal watermark on every page for illustrative demo/sample reports
    page.drawText("ILLUSTRATIVE DEMO DATA", {
      x: 110,
      y: 360,
      size: 34,
      font: fontBold,
      color: rgb(0.86, 0.65, 0.45),
      opacity: 0.24,
      rotate: degrees(35),
    });

    page.drawRectangle({
      x: MARGIN,
      y: PAGE_H - 34,
      width: CONTENT_W,
      height: 18,
      color: rgb(0.99, 0.94, 0.8),
      borderColor: rgb(0.82, 0.52, 0.12),
      borderWidth: 0.8,
    });
    page.drawText(
      sanitizePdfText(report.snapshot.demoNotice ?? "Illustrative demo data, not real measurements"),
      {
        x: MARGIN + 8,
        y: PAGE_H - 28,
        size: 8.5,
        font: fontBold,
        color: rgb(0.48, 0.27, 0.04),
      }
    );
  }

  // Footer with Report ID and short SHA-256 hash on every page
  page.drawLine({
    start: { x: MARGIN, y: 44 },
    end: { x: PAGE_W - MARGIN, y: 44 },
    thickness: 0.6,
    color: rgb(0.78, 0.82, 0.87),
  });
  page.drawText(
    sanitizePdfText(
      `BreatheTrace Civic Evidence Pack | ID: ${report.id} | SHA-256: ${hashShort}... | ${report.algoVersion}`
    ),
    {
      x: MARGIN,
      y: 30,
      size: 8,
      font: fontRegular,
      color: rgb(0.35, 0.4, 0.48),
    }
  );
  page.drawText(`Page ${pageNumber} of ${totalPages}`, {
    x: PAGE_W - MARGIN - 52,
    y: 30,
    size: 8,
    font: fontBold,
    color: rgb(0.25, 0.3, 0.38),
  });
}

/**
 * Renders a deterministic 3-page pure-JS PDF Evidence Pack using `pdf-lib` and `qrcode`.
 * Refuses to render when report completeness is below 70% (`insufficient_data`).
 */
export async function renderEvidencePackPdf(
  report: StoredEvidenceReport,
  baseUrl: string
): Promise<Uint8Array> {
  if (report.derivedStats.status !== "ready") {
    throw new Error(
      report.derivedStats.refusalReason ??
        "Cannot generate Evidence Pack PDF when data completeness is below 70%."
    );
  }

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const cleanBase = baseUrl.replace(/\/+$/, "");
  const verifyUrl = `${cleanBase}/v/${report.id}`;
  const qrBuffer = await QRCode.toBuffer(verifyUrl, {
    type: "png",
    width: 140,
    margin: 1,
  });
  const qrImage = await pdfDoc.embedPng(qrBuffer);

  const snap = report.snapshot;
  const stats = report.derivedStats;

  // =========================================================================
  // PAGE 1: 60-Second Executive Summary + Key Metrics + QR Verification
  // =========================================================================
  const page1 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 64;

  page1.drawText("BREATHETRACE CIVIC EVIDENCE PACK", {
    x: MARGIN,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.05, 0.42, 0.62),
  });
  y -= 24;
  page1.drawText(sanitizePdfText(snap.location.label), {
    x: MARGIN,
    y,
    size: 20,
    font: fontBold,
    color: rgb(0.07, 0.11, 0.18),
  });
  y -= 18;
  page1.drawText(
    sanitizePdfText(
      `Period: ${snap.period.startDate} to ${snap.period.endDate} (${snap.period.timezone}) | Purpose: ${snap.purpose} | Cell: ${snap.location.cellId}`
    ),
    {
      x: MARGIN,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.32, 0.37, 0.44),
    }
  );
  y -= 24;

  // Executive KPI Box
  page1.drawRectangle({
    x: MARGIN,
    y: y - 92,
    width: CONTENT_W - 118,
    height: 98,
    color: rgb(0.96, 0.98, 1),
    borderColor: rgb(0.8, 0.86, 0.92),
    borderWidth: 1,
  });

  const whoPm25 = stats.exceedanceTable.find(
    (r) => r.standardId === "who-2021" && r.pollutant === "pm2_5" && r.averagingPeriod === "24h"
  );

  const kpis = [
    `PM2.5 Mean: ${stats.summaryMetrics.pm25Mean.value ?? "N/A"} ug/m3 (P90: ${stats.summaryMetrics.pm25P90.value ?? "N/A"}, Max: ${stats.summaryMetrics.pm25Max.value ?? "N/A"} ug/m3)`,
    `WHO 2021 24h Exceedances (15 ug/m3): ${whoPm25?.exceedanceDays.value ?? 0} day(s), ${whoPm25?.exceedanceHours.value ?? 0} hour(s) (${whoPm25?.percentExceedingHours.value ?? 0}%)`,
    `Data Completeness: ${stats.overallCompletenessPct}% overall (${stats.pm25CompletenessPct}% PM2.5; n=${stats.summaryMetrics.pm25Mean.n}h)`,
    `Confidence: ${stats.confidence} (Open-Meteo/CAMS model estimate, not station sensors)`,
  ];
  drawLines(page1, kpis, MARGIN + 12, y - 14, fontBold, 9.5, 19, rgb(0.08, 0.14, 0.22));

  // QR verification block on top-right
  page1.drawImage(qrImage, {
    x: PAGE_W - MARGIN - 96,
    y: y - 90,
    width: 92,
    height: 92,
  });
  page1.drawText("Scan to verify", {
    x: PAGE_W - MARGIN - 82,
    y: y - 102,
    size: 8,
    font: fontBold,
    color: rgb(0.25, 0.3, 0.38),
  });

  y -= 120;
  page1.drawText("60-Second Executive Summary", {
    x: MARGIN,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y -= 18;

  const summaryParagraph = [
    `This Evidence Pack summarizes ambient air quality conditions for ${snap.location.label} (${snap.location.lat.toFixed(2)}, ${snap.location.lon.toFixed(2)}) over ${snap.period.startDate} to ${snap.period.endDate}.`,
    stats.confidencePlainExplanation,
    `Average PM2.5 during the period was ${stats.summaryMetrics.pm25Mean.value ?? "N/A"} ug/m3 (median ${stats.summaryMetrics.pm25P50.value ?? "N/A"} ug/m3, 95th percentile ${stats.summaryMetrics.pm25P95.value ?? "N/A"} ug/m3). Average PM10 was ${stats.summaryMetrics.pm10Mean.value ?? "N/A"} ug/m3 and average NO2 was ${stats.summaryMetrics.no2Mean.value ?? "N/A"} ug/m3.`,
    stats.focusWindowSummary
      ? stats.focusWindowSummary.status === "ready"
        ? `Focus Window (${stats.focusWindowSummary.config.label}, ${stats.focusWindowSummary.timezone}): PM2.5 mean ${stats.focusWindowSummary.pm25Mean.value ?? "N/A"} ug/m3 across ${stats.focusWindowSummary.observedHours}/${stats.focusWindowSummary.expectedHours} slice hours (${stats.focusWindowSummary.pm25CompletenessPct}% complete).`
        : `Focus Window (${stats.focusWindowSummary.config.label}): insufficient slice completeness (${stats.focusWindowSummary.pm25CompletenessPct}% < 70%).`
      : "",
    snap.optionalContextNote ? `Community context note: ${snap.optionalContextNote}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  y = drawLines(
    page1,
    wrapText(summaryParagraph, fontRegular, 10, CONTENT_W),
    MARGIN,
    y,
    fontRegular,
    10,
    15
  );

  y -= 16;
  page1.drawText("Cryptographic Snapshot Integrity", {
    x: MARGIN,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y -= 16;

  const integrityLines = [
    `Verification URL: ${verifyUrl}`,
    `Report ID: ${report.id} (Version ${report.version}${report.supersedesId ? `, supersedes ${report.supersedesId}` : ""})`,
    `Snapshot Captured: ${snap.capturedAt} | Algorithm: ${report.algoVersion}`,
    `SHA-256 Digest: ${report.sha256}`,
  ];
  y = drawLines(page1, integrityLines, MARGIN, y, fontRegular, 8.8, 14);

  y -= 16;
  page1.drawText("Important Limitations", {
    x: MARGIN,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y -= 15;
  drawLines(
    page1,
    wrapText(stats.limitations, fontRegular, 9.5, CONTENT_W),
    MARGIN,
    y,
    fontRegular,
    9.5,
    14
  );

  // =========================================================================
  // PAGE 2: Diurnal Vector Chart + Weekday Split + Exceedance Table
  // =========================================================================
  const page2 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y2 = PAGE_H - 64;

  page2.drawText("Diurnal Pattern & Regulatory Exceedances", {
    x: MARGIN,
    y: y2,
    size: 14,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y2 -= 16;
  page2.drawText(
    sanitizePdfText(`Hourly Mean PM2.5 by Local Hour (${snap.period.timezone}) vs WHO 2021 24h Limit (15 ug/m3)`),
    {
      x: MARGIN,
      y: y2,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.32, 0.37, 0.44),
    }
  );
  y2 -= 165;

  // Draw vector diurnal bar chart directly with pdf-lib primitives
  const chartX = MARGIN + 26;
  const chartY = y2 + 18;
  const chartW = CONTENT_W - 36;
  const chartH = 128;
  const maxDiurnal = Math.max(
    20,
    ...stats.diurnalProfile.map((b) => b.pm2_5Mean.value ?? 0)
  );
  page2.drawRectangle({
    x: chartX,
    y: chartY,
    width: chartW,
    height: chartH,
    borderColor: rgb(0.8, 0.84, 0.89),
    borderWidth: 0.7,
    color: rgb(0.99, 0.99, 1),
  });

  const whoLineY = chartY + (15 / maxDiurnal) * chartH;
  if (whoLineY <= chartY + chartH) {
    page2.drawLine({
      start: { x: chartX, y: whoLineY },
      end: { x: chartX + chartW, y: whoLineY },
      thickness: 1,
      dashArray: [4, 3],
      color: rgb(0, 0.58, 0.42),
    });
    page2.drawText("WHO 15", {
      x: chartX + chartW - 38,
      y: Math.min(chartY + chartH - 10, whoLineY + 3),
      size: 7.5,
      font: fontBold,
      color: rgb(0, 0.5, 0.36),
    });
  }

  const slotW = chartW / Math.max(1, stats.diurnalProfile.length);
  stats.diurnalProfile.forEach((b, idx) => {
    const val = b.pm2_5Mean.value ?? 0;
    const barH = Math.max(1, (val / maxDiurnal) * (chartH - 14));
    const bx = chartX + idx * slotW + 2;
    const bw = Math.max(4, slotW - 4);
    page2.drawRectangle({
      x: bx,
      y: chartY,
      width: bw,
      height: barH,
      color: val > 15 ? rgb(0.84, 0.37, 0) : rgb(0, 0.45, 0.7),
    });
    if (idx % 3 === 0) {
      page2.drawText(`${String(b.hourLocal).padStart(2, "0")}`, {
        x: bx,
        y: chartY - 11,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.35, 0.4, 0.48),
      });
    }
  });

  y2 -= 12;
  const weekdaySummary = stats.weekdayProfile
    .map(
      (w) =>
        `${w.label}: PM2.5 mean ${w.pm2_5Mean.value ?? "N/A"} ug/m3 (n=${w.pm2_5Mean.n}h), NO2 mean ${w.no2Mean.value ?? "N/A"} ug/m3`
    )
    .join("   |   ");
  y2 = drawLines(
    page2,
    wrapText(weekdaySummary, fontRegular, 9, CONTENT_W),
    MARGIN,
    y2,
    fontRegular,
    9,
    13
  );

  y2 -= 14;
  page2.drawText("Exceedance Table (WHO 2021 & Local National Standard)", {
    x: MARGIN,
    y: y2,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y2 -= 16;

  // Table header
  page2.drawText("Standard / Pollutant / Period", { x: MARGIN, y: y2, size: 8.5, font: fontBold });
  page2.drawText("Limit", { x: MARGIN + 195, y: y2, size: 8.5, font: fontBold });
  page2.drawText("Mean", { x: MARGIN + 260, y: y2, size: 8.5, font: fontBold });
  page2.drawText("Exc. Hours (%)", { x: MARGIN + 325, y: y2, size: 8.5, font: fontBold });
  page2.drawText("Exc. Days", { x: MARGIN + 425, y: y2, size: 8.5, font: fontBold });
  y2 -= 6;
  page2.drawLine({
    start: { x: MARGIN, y: y2 },
    end: { x: PAGE_W - MARGIN, y: y2 },
    thickness: 0.6,
    color: rgb(0.75, 0.8, 0.85),
  });
  y2 -= 13;

  for (const row of stats.exceedanceTable.slice(0, 14)) {
    if (y2 < 74) {
      break;
    }
    page2.drawText(
      sanitizePdfText(`${row.standardName} | ${row.pollutant.toUpperCase()} (${row.averagingPeriod})`),
      { x: MARGIN, y: y2, size: 8.3, font: fontRegular }
    );
    page2.drawText(sanitizePdfText(`${row.limit} ${row.unit}`), {
      x: MARGIN + 195,
      y: y2,
      size: 8.3,
      font: fontRegular,
    });
    page2.drawText(sanitizePdfText(`${row.periodMean.value ?? "N/A"}`), {
      x: MARGIN + 260,
      y: y2,
      size: 8.3,
      font: fontRegular,
    });
    page2.drawText(
      sanitizePdfText(`${row.exceedanceHours.value ?? 0} (${row.percentExceedingHours.value ?? 0}%)`),
      { x: MARGIN + 325, y: y2, size: 8.3, font: fontRegular }
    );
    page2.drawText(sanitizePdfText(`${row.exceedanceDays.value ?? 0}`), {
      x: MARGIN + 425,
      y: y2,
      size: 8.3,
      font: fontRegular,
    });
    y2 -= 15;
  }

  // =========================================================================
  // PAGE 3: Worst 5 Days + Provenance + Limitations + Neutral Letter
  // =========================================================================
  const page3 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y3 = PAGE_H - 64;

  page3.drawText("Worst 5 Days (by Daily Mean PM2.5)", {
    x: MARGIN,
    y: y3,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y3 -= 15;

  for (const day of stats.worstDays) {
    const line = `${day.localDate} | PM2.5 mean: ${day.pm25Mean.value ?? "N/A"} ug/m3 | Peak hour: ${day.pm25Max.value ?? "N/A"} ug/m3 | PM10 mean: ${day.pm10Mean.value ?? "N/A"} ug/m3 | Hours: ${day.hoursObserved}`;
    page3.drawText(sanitizePdfText(line), { x: MARGIN, y: y3, size: 8.8, font: fontRegular });
    y3 -= 14;
  }

  y3 -= 10;
  page3.drawText("Data Provenance & Standards Versions", {
    x: MARGIN,
    y: y3,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y3 -= 15;

  const provLines = [
    `Sources: ${snap.sourceLabels.join("; ")}`,
    ...snap.standardsUsed.map(
      (s) => `${s.id}: ${s.version ?? "unversioned"} (${s.verificationStatus})`
    ),
  ];
  y3 = drawLines(
    page3,
    provLines.flatMap((l) => wrapText(l, fontRegular, 8.3, CONTENT_W)),
    MARGIN,
    y3,
    fontRegular,
    8.3,
    12
  );

  y3 -= 10;
  page3.drawText("Drafted Neutral Authority Letter", {
    x: MARGIN,
    y: y3,
    size: 12,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y3 -= 15;

  const letterText = stats.letter?.bodyMarkdown ?? "";
  drawLines(
    page3,
    wrapText(letterText, fontRegular, 8.6, CONTENT_W),
    MARGIN,
    y3,
    fontRegular,
    8.6,
    12.5,
    rgb(0.12, 0.16, 0.22),
    58
  );

  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) =>
    addChromeToPage({
      page: p,
      pageNumber: idx + 1,
      totalPages: pages.length,
      report,
      fontRegular,
      fontBold,
    })
  );

  return pdfDoc.save();
}
