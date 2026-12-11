/** Groq Cloud chat completions (OpenAI-compatible endpoint). */
import { config } from "./config";
import { fetchJson, UpstreamError } from "./http";
import { log } from "./logger";

interface ChatResponse {
  choices: { message: { content: string } }[];
  usage?: { prompt_tokens: number; completion_tokens: number };
}

/** Calls the primary model; on a rate limit (429) falls back to a smaller model with its own quota. */
export async function chat(system: string, user: string) {
  try {
    return await chatWith(config.llm.model, system, user);
  } catch (e) {
    const fallback = config.llm.fallbackModel;
    if (!(e instanceof UpstreamError && e.status === 429) || !fallback || fallback === config.llm.model) throw e;
    log.warn("llm.fallback", { from: config.llm.model, to: fallback });
    return chatWith(fallback, system, user);
  }
}

async function chatWith(model: string, system: string, user: string) {
  const res = await fetchJson<ChatResponse>("groq", `${config.llm.baseUrl}/chat/completions`, {
    method: "POST",
    timeoutMs: 60_000,
    headers: { Authorization: `Bearer ${config.llm.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: config.llm.maxTokens,
      // gpt-oss is a reasoning model: keep reasoning short for latency and hide it from the output
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: config.llm.reasoningEffort, include_reasoning: false } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  return {
    model,
    text: res.choices[0]?.message?.content?.trim() ?? "",
    promptTokens: res.usage?.prompt_tokens ?? 0,
    completionTokens: res.usage?.completion_tokens ?? 0,
  };
}
