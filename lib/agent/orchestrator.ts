import type { SourceAdapterDeps } from "@/lib/sources";
import { extractToolNumbers, verifyNumericClaims } from "./claim-verifier";
import { buildGroundedUserPrompt, buildSystemPrompt } from "./prompts";
import { resolveConfiguredLlmProvider, type LlmProviderAdapter } from "./provider";
import { buildSafetyPrefix, containsForbiddenAccusation, inspectUserMessageSafety } from "./safety";
import { ChatResponseSchema, type ChatRequest, type ChatResponse, type SafetyFlag } from "./schema";
import { buildDeterministicTemplateResponse } from "./template-fallback";
import { executeSelectedTools } from "./tools";

export interface ChatOrchestratorDeps {
  sourceDeps?: SourceAdapterDeps;
  provider?: LlmProviderAdapter | null;
  env?: Record<string, string | undefined>;
  nowFn?: () => Date;
}

function defaultFollowups(): string[] {
  return [
    "What does the 48-hour forecast look like?",
    "How do the past 14 days compare against WHO 2021 guidelines?",
    "Should sensitive groups wear an N95/FFP2 mask outdoors right now?",
  ];
}

function finalizeSafetyFlags(
  baseFlags: SafetyFlag[],
  confidence: "High" | "Medium" | "Low",
  isDemo: boolean
): SafetyFlag[] {
  const out = new Set<SafetyFlag>(baseFlags);
  if (confidence === "Low") {
    out.add("low_confidence_caution");
  }
  if (isDemo) {
    out.add("demo_data");
  }
  return Array.from(out);
}

/**
 * Runs a grounded chat turn using the 3 Attempt 1 tools (`get_current_air`, `get_forecast`,
 * `get_history_stats`), post-generation numeric claim verification (regenerating once on
 * failure), neutrality/safety guards, and deterministic template fallback.
 */
export async function runGroundedChat(
  request: ChatRequest,
  deps: ChatOrchestratorDeps = {}
): Promise<ChatResponse> {
  const now = (deps.nowFn ?? (() => new Date()))();
  const baseSafetyFlags = inspectUserMessageSafety(request.message);
  const bundle = await executeSelectedTools(request, deps.sourceDeps);
  const safetyFlags = finalizeSafetyFlags(baseSafetyFlags, bundle.confidence, bundle.isDemo);

  const provider =
    deps.provider !== undefined ? deps.provider : resolveConfiguredLlmProvider(deps.env);

  // Zero-key / Demo Mode deterministic fallback
  if (!provider) {
    const template = buildDeterministicTemplateResponse(bundle, safetyFlags, request.message);
    return ChatResponseSchema.parse({
      apiVersion: "1.0.0",
      generatedAt: now.toISOString(),
      dataAsOf: bundle.dataAsOf,
      answer_markdown: template.answer_markdown,
      key_numbers: bundle.keyNumbers,
      confidence: bundle.confidence,
      sources: bundle.sources,
      safety_flags: safetyFlags,
      followups: template.followups,
      mode: "template_fallback",
      toolsUsed: bundle.toolsUsed,
      verification: {
        passed: true,
        regenerated: false,
        fellBackToTemplate: true,
        ungroundedNumbers: [],
      },
    });
  }

  const systemPrompt = buildSystemPrompt();
  const toolNumbers = extractToolNumbers(bundle);
  const safetyPrefix = buildSafetyPrefix(safetyFlags);

  let regenerated = false;
  let lastUngrounded: string[] = [];
  let regenerationReason: string | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt === 1) {
      regenerated = true;
    }

    let draft: string;
    try {
      draft = await provider.generate({
        systemPrompt,
        userPrompt: buildGroundedUserPrompt({
          message: request.message,
          bundle,
          safetyFlags,
          ...(regenerationReason ? { regenerationReason } : {}),
        }),
      });
    } catch {
      break;
    }

    const hasAccusation = containsForbiddenAccusation(draft);
    const claimCheck = verifyNumericClaims(draft, toolNumbers);

    if (!hasAccusation && claimCheck.passed) {
      const demoHeader = bundle.isDemo
        ? `**${bundle.demoNotice ?? "Illustrative demo data, not real measurements"}**\n\n`
        : "";
      const prefixBlock = safetyPrefix ? `${safetyPrefix}\n\n` : "";
      const answer = `${prefixBlock}${demoHeader}${draft}`;

      return ChatResponseSchema.parse({
        apiVersion: "1.0.0",
        generatedAt: now.toISOString(),
        dataAsOf: bundle.dataAsOf,
        answer_markdown: answer,
        key_numbers: bundle.keyNumbers,
        confidence: bundle.confidence,
        sources: bundle.sources,
        safety_flags: safetyFlags,
        followups: defaultFollowups(),
        mode: "llm",
        toolsUsed: bundle.toolsUsed,
        verification: {
          passed: true,
          regenerated,
          fellBackToTemplate: false,
          ungroundedNumbers: [],
        },
      });
    }

    lastUngrounded = claimCheck.ungroundedNumbers;
    const reasons: string[] = [];
    if (!claimCheck.passed) {
      reasons.push(`Ungrounded numbers found: ${claimCheck.ungroundedNumbers.join(", ")}`);
    }
    if (hasAccusation) {
      reasons.push("Forbidden certainty or private-entity attribution phrasing detected");
    }
    regenerationReason = reasons.join("; ");
  }

  // Fallback to deterministic template after LLM failure or 2 failed verifications
  const fallback = buildDeterministicTemplateResponse(bundle, safetyFlags, request.message);
  return ChatResponseSchema.parse({
    apiVersion: "1.0.0",
    generatedAt: now.toISOString(),
    dataAsOf: bundle.dataAsOf,
    answer_markdown: fallback.answer_markdown,
    key_numbers: bundle.keyNumbers,
    confidence: bundle.confidence,
    sources: bundle.sources,
    safety_flags: safetyFlags,
    followups: fallback.followups,
    mode: "template_fallback",
    toolsUsed: bundle.toolsUsed,
    verification: {
      passed: false,
      regenerated,
      fellBackToTemplate: true,
      ungroundedNumbers: lastUngrounded,
    },
  });
}
