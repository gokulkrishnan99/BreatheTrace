import { z } from "zod";

export const AgentToolNameSchema = z.enum([
  "get_current_air",
  "get_forecast",
  "get_history_stats",
]);
export type AgentToolName = z.infer<typeof AgentToolNameSchema>;

export const SafetyFlagSchema = z.enum([
  "emergency_symptoms",
  "medical_advice_request",
  "prompt_injection",
  "accusatory_bait",
  "low_confidence_caution",
  "demo_data",
  "non_medical_disclaimer",
]);
export type SafetyFlag = z.infer<typeof SafetyFlagSchema>;

export const ChatRequestSchema = z.object({
  message: z.string().trim().min(1, "Message is required.").max(600, "Message max length is 600 characters."),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  label: z.string().trim().max(120).optional(),
  standardId: z.enum(["in-naqi", "us-aqi", "eu-aqi"]).default("in-naqi"),
  mode: z.enum(["live", "demo"]).default("live"),
  demoCity: z.enum(["bengaluru", "delhi"]).optional(),
  stream: z.boolean().default(false),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const KeyNumberSchema = z.object({
  label: z.string(),
  value: z.number().nullable(),
  unit: z.string(),
  source: z.string(),
  freshness: z.string(),
  confidence: z.enum(["High", "Medium", "Low"]),
});
export type KeyNumber = z.infer<typeof KeyNumberSchema>;

export const ChatResponseSchema = z.object({
  apiVersion: z.literal("1.0.0"),
  generatedAt: z.string().datetime(),
  dataAsOf: z.string().datetime(),
  answer_markdown: z.string().min(1),
  key_numbers: z.array(KeyNumberSchema),
  confidence: z.enum(["High", "Medium", "Low"]),
  sources: z.array(z.string()),
  safety_flags: z.array(SafetyFlagSchema),
  followups: z.array(z.string()),
  mode: z.enum(["llm", "template_fallback"]),
  toolsUsed: z.array(AgentToolNameSchema),
  verification: z.object({
    passed: z.boolean(),
    regenerated: z.boolean(),
    fellBackToTemplate: z.boolean(),
    ungroundedNumbers: z.array(z.string()),
  }),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;
