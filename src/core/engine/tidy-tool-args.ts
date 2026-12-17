/**
 * A tool call's arguments with every null field dropped, at any depth. GPT models (ChatGPT through
 * Codex, and OpenAI-compatible services) often send null for an optional field they leave out,
 * where Claude omits it; the tool shapes read "left out" and refuse null, so the call would fail
 * and cost a retry. Every other value, empty strings and arrays included, is kept as sent.
 */
export function tidyToolArgs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(tidyToolArgs)
  if (value === null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) if (v !== null) out[key] = tidyToolArgs(v)
  return out
}
