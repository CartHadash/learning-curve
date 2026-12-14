/** Adds up the tokens of every model call in one Claude run, counting each message once. */
export interface TokenTotals {
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
}

export interface MessageUsage {
  input_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  output_tokens?: number | null
}

/** One message is reported several times as it streams; the last report for an id wins. */
export function sumUsage(messages: Array<{ id: string; usage: MessageUsage }>): TokenTotals {
  const last = new Map<string, MessageUsage>()
  for (const m of messages) last.set(m.id, m.usage)
  const totals: TokenTotals = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  for (const u of last.values()) {
    totals.input += u.input_tokens ?? 0
    totals.cacheRead += u.cache_read_input_tokens ?? 0
    totals.cacheWrite += u.cache_creation_input_tokens ?? 0
    totals.output += u.output_tokens ?? 0
  }
  return totals
}
