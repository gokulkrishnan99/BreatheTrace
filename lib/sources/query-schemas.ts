import { z } from "zod";

const StandardQuerySchema = z.enum(["in-naqi", "us-aqi", "eu-aqi"]).default("in-naqi");
const ModeQuerySchema = z.enum(["live", "demo"]).default("live");
const DemoCityQuerySchema = z.enum(["bengaluru", "delhi"]).default("bengaluru");

export const AirLocationQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lon: z.coerce.number().min(-180).max(180).optional(),
    standard: StandardQuerySchema,
    mode: ModeQuerySchema,
    demoCity: DemoCityQuerySchema,
  })
  .superRefine((val, ctx) => {
    if (val.mode === "live" && (val.lat === undefined || val.lon === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "lat and lon query parameters are required when mode=live.",
      });
    }
  });

export const HistoryQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lon: z.coerce.number().min(-180).max(180).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "startDate must be YYYY-MM-DD"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "endDate must be YYYY-MM-DD"),
    standard: StandardQuerySchema,
    mode: ModeQuerySchema,
    demoCity: DemoCityQuerySchema,
  })
  .superRefine((val, ctx) => {
    if (val.mode === "live" && (val.lat === undefined || val.lon === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "lat and lon query parameters are required when mode=live.",
      });
    }
  });

export const GeocodeQuerySchema = z.object({
  q: z.string().trim().min(2, "Search query q must be at least 2 characters.").max(120),
});

/**
 * Extracts raw query parameters from a Request URL into a plain object for Zod parsing.
 */
export function urlSearchParamsToObject(url: string): Record<string, string> {
  const parsed = new URL(url);
  const out: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}
