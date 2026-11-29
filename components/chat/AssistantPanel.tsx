"use client";

import { Bot, Send, ShieldAlert, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChatResponse } from "@/lib/agent/schema";
import type { DemoCityId } from "@/lib/sources";
import type { RegionalStandardId } from "@/lib/standards";

interface AssistantPanelProps {
  lat: number;
  lon: number;
  label: string;
  standardId: RegionalStandardId;
  mode: "live" | "demo";
  demoCity?: DemoCityId | undefined;
}

const STARTER_PROMPTS = [
  "Is it safe to exercise outdoors right now?",
  "What does the 48-hour forecast look like?",
  "How do the past 14 days compare to WHO 2021 guidelines?",
];

/**
 * Grounded AI assistant panel wired to `/api/chat` (3 core tools, numeric claim
 * verifier, and zero-key deterministic template fallback).
 */
export function AssistantPanel({
  lat,
  lon,
  label,
  standardId,
  mode,
  demoCity,
}: AssistantPanelProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamedText, setStreamedText] = useState("");
  const [response, setResponse] = useState<ChatResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const askQuestion = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed) {
      return;
    }

    setLoading(true);
    setError(null);
    setStreamedText("");
    setResponse(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          message: trimmed,
          lat,
          lon,
          label,
          standardId,
          mode,
          ...(demoCity ? { demoCity } : {}),
          stream: true,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errBody.error ?? `Assistant request failed (${res.status}).`);
        return;
      }

      if (!res.body) {
        const json = (await res.json()) as ChatResponse;
        setResponse(json);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const rawEvent of events) {
          const lines = rawEvent.split("\n");
          const eventLine = lines.find((l) => l.startsWith("event:"));
          const dataLine = lines.find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) {
            continue;
          }
          const eventName = eventLine.slice(6).trim();
          const payload = JSON.parse(dataLine.slice(5).trim()) as
            | { delta: string }
            | ChatResponse;

          if (eventName === "delta" && "delta" in payload) {
            setStreamedText((prev) => prev + payload.delta);
          } else if (eventName === "done" && "answer_markdown" in payload) {
            setResponse(payload);
            setStreamedText(payload.answer_markdown);
          }
        }
      }
    } catch {
      setError("Unable to reach the assistant right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void askQuestion(input);
  };

  return (
    <Card aria-label="Grounded air quality assistant">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" aria-hidden="true" />
            <CardTitle>Ask BreatheTrace (Grounded Assistant)</CardTitle>
          </div>
          <Badge variant="outline">3 Tools · Numeric Claim Verifier</Badge>
        </div>
        <CardDescription>
          Answers are strictly grounded in live or demo tool outputs (current air, 48h forecast,
          14-day history) and automatically fall back to a verified template if no LLM key is set.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => {
                setInput(prompt);
                void askQuestion(prompt);
              }}
              className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs hover:bg-accent disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <label htmlFor="assistant-question" className="sr-only">
            Ask a question about air quality for {label}
          </label>
          <input
            id="assistant-question"
            type="text"
            maxLength={600}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${label} air quality, forecast, or WHO exceedances...`}
            className="h-10 flex-1 rounded-md border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" disabled={loading || input.trim().length === 0}>
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? "Checking..." : "Ask"}</span>
          </Button>
        </form>

        {error && (
          <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </p>
        )}

        {(streamedText || response) && (
          <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4" aria-live="polite">
            {response && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-medium">
                  {response.confidence === "Low" ? (
                    <ShieldAlert className="h-3 w-3 text-amber-600" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="h-3 w-3 text-sky-600" aria-hidden="true" />
                  )}
                  Confidence: {response.confidence}
                </span>
                <span className="rounded border border-border bg-background px-2 py-0.5">
                  Mode: {response.mode === "llm" ? "Grounded LLM" : "Deterministic Template Fallback"}
                </span>
                <span className="rounded border border-border bg-background px-2 py-0.5">
                  Tools: {response.toolsUsed.join(", ")}
                </span>
              </div>
            )}

            <div className="whitespace-pre-wrap text-sm leading-relaxed">
              {response?.answer_markdown ?? streamedText}
            </div>

            {response && response.key_numbers.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {response.key_numbers.map((kn) => (
                  <div
                    key={kn.label}
                    className="rounded-md border border-border bg-background p-2.5 text-xs"
                  >
                    <p className="text-muted-foreground">{kn.label}</p>
                    <p className="text-base font-bold">
                      {kn.value ?? "N/A"} <span className="text-xs font-normal">{kn.unit}</span>
                    </p>
                    <p className="truncate text-muted-foreground">
                      {kn.source} · {kn.freshness} · {kn.confidence}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {response && response.followups.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                {response.followups.map((f) => (
                  <button
                    key={f}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setInput(f);
                      void askQuestion(f);
                    }}
                    className="rounded border border-border bg-background px-2.5 py-1 text-xs hover:bg-accent"
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
