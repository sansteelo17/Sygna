import { config } from "./config.js";
import type { DailyInsight } from "./insights.js";

interface LlmRewriteResult {
  summary: string;
  whatChanged: string;
  anomaly: string | null;
}

export async function maybePolishInsights(payload: Record<string, unknown>): Promise<LlmRewriteResult | null> {
  if (!config.enableAi || !config.openAiKey || !config.openAiModel) {
    return null;
  }

  try {
    const response = await fetch(`${config.openAiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.openAiKey}`
      },
      body: JSON.stringify({
        model: config.openAiModel,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "You rewrite internal analytics notes into crisp plain English. Keep every number exact. Return JSON with keys summary, whatChanged, anomaly."
          },
          {
            role: "user",
            content: JSON.stringify(payload)
          }
        ]
      })
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return null;
    }

    const parsed = JSON.parse(content) as Partial<DailyInsight>;
    if (typeof parsed.summary !== "string" || typeof parsed.whatChanged !== "string") {
      return null;
    }

    return {
      summary: parsed.summary.trim(),
      whatChanged: parsed.whatChanged.trim(),
      anomaly: typeof parsed.anomaly === "string" && parsed.anomaly.trim().length > 0 ? parsed.anomaly.trim() : null
    };
  } catch {
    return null;
  }
}
