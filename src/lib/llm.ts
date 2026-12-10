/** Groq Cloud chat completions (OpenAI-compatible endpoint). */
import { config } from "./config";
import { fetchJson } from "./http";

interface ChatResponse {
  choices: { message: { content: string } }[];
  usage?: { prompt_tokens: number; completion_tokens: number };
}

export async function chat(system: string, user: string) {
  const res = await fetchJson<ChatResponse>("groq", `${config.llm.baseUrl}/chat/completions`, {
    method: "POST",
    timeoutMs: 60_000,
    headers: { Authorization: `Bearer ${config.llm.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.llm.model,
      temperature: 0.1,
      max_tokens: config.llm.maxTokens,
      // gpt-oss is a reasoning model: keep reasoning short for latency and hide it from the output
      ...(config.llm.model.startsWith("openai/gpt-oss") ? { reasoning_effort: config.llm.reasoningEffort, include_reasoning: false } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  return {
    text: res.choices[0]?.message?.content?.trim() ?? "",
    promptTokens: res.usage?.prompt_tokens ?? 0,
    completionTokens: res.usage?.completion_tokens ?? 0,
  };
}
