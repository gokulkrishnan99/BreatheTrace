import type { DiurnalBucket } from "@/lib/evidence/types";

/**
 * Generates an accessible, direct-labelled inline SVG bar chart of hourly diurnal PM2.5
 * in the report's stated timezone, with a dashed WHO 2021 24-hour guideline reference line.
 */
export function buildDiurnalChartSvg(
  diurnalProfile: ReadonlyArray<DiurnalBucket>,
  timezone: string,
  whoLimit = 15
): string {
  const width = 720;
  const height = 240;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 24;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = diurnalProfile.map((b) => b.pm2_5Mean.value ?? 0);
  const maxVal = Math.max(whoLimit * 1.2, ...values, 10);
  const barSlot = plotW / Math.max(1, diurnalProfile.length);
  const barW = Math.max(6, barSlot - 6);

  const yFor = (v: number): number => padTop + plotH - (v / maxVal) * plotH;
  const whoY = yFor(whoLimit);

  const bars = diurnalProfile
    .map((bucket, idx) => {
      const val = bucket.pm2_5Mean.value ?? 0;
      const x = padLeft + idx * barSlot + 3;
      const y = yFor(val);
      const barH = Math.max(1, padTop + plotH - y);
      const fill = val > whoLimit ? "#D55E00" : "#0072B2";
      const label = idx % 3 === 0 ? String(bucket.hourLocal).padStart(2, "0") : "";
      const valText = bucket.pm2_5Mean.value !== null ? String(Math.round(val)) : "";

      return [
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="${fill}" rx="2" />`,
        valText && idx % 2 === 0
          ? `<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 4).toFixed(1)}" text-anchor="middle" font-size="9" fill="#334155">${valText}</text>`
          : "",
        label
          ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(height - 12).toFixed(1)}" text-anchor="middle" font-size="10" fill="#475569">${label}h</text>`
          : "",
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Diurnal PM2.5 hourly mean chart in ${timezone}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" />`,
    `<line x1="${padLeft}" y1="${(padTop + plotH).toFixed(1)}" x2="${width - padRight}" y2="${(padTop + plotH).toFixed(1)}" stroke="#cbd5e1" stroke-width="1" />`,
    `<line x1="${padLeft}" y1="${whoY.toFixed(1)}" x2="${width - padRight}" y2="${whoY.toFixed(1)}" stroke="#009E73" stroke-width="1.5" stroke-dasharray="5 4" />`,
    `<text x="${width - padRight}" y="${Math.max(12, whoY - 5).toFixed(1)}" text-anchor="end" font-size="10" fill="#009E73">WHO 2021 24h (${whoLimit} ug/m3)</text>`,
    bars,
    `<text x="${padLeft}" y="14" font-size="11" font-weight="bold" fill="#0f172a">Diurnal Mean PM2.5 (ug/m3 · ${timezone})</text>`,
    `</svg>`,
  ].join("");
}
