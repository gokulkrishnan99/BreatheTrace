import { z } from "zod";

export interface LlmGenerationInput {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
}

export interface LlmProviderAdapter {
  readonly name: "gemini" | "anthropic";
  generate(input: LlmGenerationInput): Promise<string>;
}

const GeminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(z.object({ text: z.string().optional() })).optional(),
          })
          .optional(),
      })
    )
    .optional(),
});

const AnthropicResponseSchema = z.object({
  content: z
    .array(
      z.object({
        type: z.string(),
        text: z.string().optional(),
      })
    )
    .optional(),
});

/**
 * Gemini REST API adapter (zero extra SDK dependencies; uses runtime GEMINI_API_KEY).
 */
export class GeminiRestProvider implements LlmProviderAdapter {
  readonly name = "gemini" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(apiKey: string, model = "gemini-2.5-flash", fetchImpl: typeof fetch = fetch) {
    this.apiKey = apiKey;
    this.model = model;
    this.fetchImpl = fetchImpl;
  }

  async generate(input: LlmGenerationInput): Promise<string> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const response = await this.fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: input.userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: input.maxTokens ?? 600,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Gemini API responded with HTTP ${response.status}.`);
    }

    const raw: unknown = await response.json();
    const parsed = GeminiResponseSchema.parse(raw);
    const text = parsed.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) {
      throw new Error("Gemini API returned an empty candidate.");
    }
    return text;
  }
}

/**
 * Anthropic Claude REST API adapter (zero extra SDK dependencies; uses runtime ANTHROPIC_API_KEY).
 */
export class AnthropicRestProvider implements LlmProviderAdapter {
  readonly name = "anthropic" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    apiKey: string,
    model = "claude-3-5-haiku-latest",
    fetchImpl: typeof fetch = fetch
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.fetchImpl = fetchImpl;
  }

  async generate(input: LlmGenerationInput): Promise<string> {
    const response = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: input.maxTokens ?? 600,
        temperature: 0.1,
        system: input.systemPrompt,
        messages: [{ role: "user", content: input.userPrompt }],
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Anthropic API responded with HTTP ${response.status}.`);
    }

    const raw: unknown = await response.json();
    const parsed = AnthropicResponseSchema.parse(raw);
    const text = parsed.content
      ?.filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text ?? "")
      .join("")
      .trim();

    if (!text) {
      throw new Error("Anthropic API returned an empty message.");
    }
    return text;
  }
}

/**
 * Resolves the configured LLM adapter from environment variables, returning `null`
 * in zero-key mode (causing the orchestrator to use deterministic template fallback).
 */
export function resolveConfiguredLlmProvider(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch
): LlmProviderAdapter | null {
  const provider = env.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();

  if (provider === "anthropic") {
    return anthropicKey ? new AnthropicRestProvider(anthropicKey, undefined, fetchImpl) : null;
  }
  if (provider === "gemini") {
    return geminiKey ? new GeminiRestProvider(geminiKey, undefined, fetchImpl) : null;
  }
  if (geminiKey) {
    return new GeminiRestProvider(geminiKey, undefined, fetchImpl);
  }
  if (anthropicKey) {
    return new AnthropicRestProvider(anthropicKey, undefined, fetchImpl);
  }
  return null;
}
