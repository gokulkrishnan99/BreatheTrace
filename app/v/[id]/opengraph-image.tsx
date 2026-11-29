import { ImageResponse } from "next/og";
import { verifyStoredReport } from "@/lib/integrity";
import { buildOgCardModel } from "@/lib/pdf/og-card-model";
import { getStoredReportById } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "BreatheTrace Verifiable Air Quality Evidence Card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface OpenGraphImageProps {
  params: Promise<{ id: string }>;
}

const BADGE_STYLES: Record<
  "verified" | "tampered" | "demo" | "not_found",
  { bg: string; border: string; text: string }
> = {
  verified: { bg: "#ecfdf5", border: "#10b981", text: "#065f46" },
  demo: { bg: "#fffbeb", border: "#d97706", text: "#92400e" },
  tampered: { bg: "#fef2f2", border: "#ef4444", text: "#991b1b" },
  not_found: { bg: "#f1f5f9", border: "#64748b", text: "#334155" },
};

/**
 * Generates a deterministic 1200x630 PNG OpenGraph card for `/v/{id}` strictly
 * from the stored snapshot and its server-side integrity verification.
 */
export default async function OpenGraphImage({ params }: OpenGraphImageProps) {
  const { id } = await params;
  const report = await getStoredReportById(id);
  const verification = report ? verifyStoredReport(report) : null;
  const model = buildOgCardModel(report, verification);
  const badge = BADGE_STYLES[model.badgeTone];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0f172a",
          color: "#f8fafc",
          padding: "44px 52px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              width: "100%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "36px",
                  height: "36px",
                  borderRadius: "8px",
                  backgroundColor: "#0ea5e9",
                  color: "#0f172a",
                  fontSize: "20px",
                  fontWeight: 700,
                }}
              >
                BT
              </div>
              <div style={{ display: "flex", fontSize: "22px", fontWeight: 700, color: "#e2e8f0" }}>
                BreatheTrace Evidence Pack
              </div>
            </div>

            <div
              style={{
                display: "flex",
                padding: "8px 16px",
                borderRadius: "9999px",
                backgroundColor: badge.bg,
                border: `2px solid ${badge.border}`,
                color: badge.text,
                fontSize: "16px",
                fontWeight: 700,
              }}
            >
              {model.badgeText}
            </div>
          </div>

          {model.demoBanner && (
            <div
              style={{
                display: "flex",
                padding: "10px 16px",
                borderRadius: "8px",
                backgroundColor: "#451a03",
                border: "1px solid #d97706",
                color: "#fde68a",
                fontSize: "17px",
                fontWeight: 600,
              }}
            >
              {model.demoBanner}
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div
              style={{
                display: "flex",
                fontSize: "40px",
                fontWeight: 700,
                color: "#ffffff",
                lineHeight: 1.15,
              }}
            >
              {model.title}
            </div>
            <div style={{ display: "flex", fontSize: "20px", color: "#94a3b8" }}>
              {model.subtitle}
            </div>
          </div>

          {model.statusBanner && (
            <div
              style={{
                display: "flex",
                padding: "12px 16px",
                borderRadius: "8px",
                backgroundColor: "#1e293b",
                border: "1px solid #ef4444",
                color: "#fecaca",
                fontSize: "18px",
                fontWeight: 600,
              }}
            >
              {model.statusBanner}
            </div>
          )}
        </div>

        {model.metrics.length > 0 && (
          <div style={{ display: "flex", gap: "20px", width: "100%" }}>
            {model.metrics.map((metric) => (
              <div
                key={metric.label}
                style={{
                  display: "flex",
                  flex: 1,
                  flexDirection: "column",
                  justifyContent: "space-between",
                  padding: "20px 22px",
                  borderRadius: "12px",
                  backgroundColor: "#1e293b",
                  border: "1px solid #334155",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", fontSize: "16px", color: "#94a3b8", fontWeight: 600 }}>
                  {metric.label}
                </div>
                <div style={{ display: "flex", fontSize: "32px", color: "#38bdf8", fontWeight: 700 }}>
                  {metric.value}
                </div>
                <div style={{ display: "flex", fontSize: "15px", color: "#cbd5e1" }}>
                  {metric.sublabel}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {model.focusWindowText && (
            <div
              style={{
                display: "flex",
                padding: "10px 16px",
                borderRadius: "8px",
                backgroundColor: "#0c4a6e",
                border: "1px solid #0284c7",
                color: "#e0f2fe",
                fontSize: "17px",
                fontWeight: 600,
              }}
            >
              {model.focusWindowText}
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              paddingTop: "14px",
              borderTop: "1px solid #334155",
              fontSize: "16px",
              color: "#94a3b8",
            }}
          >
            <div style={{ display: "flex" }}>{model.footerLeft}</div>
            <div style={{ display: "flex" }}>{model.footerRight}</div>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
