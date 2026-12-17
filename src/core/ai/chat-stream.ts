/** Reading a streamed chat completion: server-sent events, tool calls in pieces, and token usage. */
import type { TokenTotals } from '../usage/sum'

/** Splits a stream of text into events and returns each event's `data` payload. */
export class SseLines {
  private buffer = ''
  private data: string[] = []
  private seen = false

  /** Whether any `data:` line came at all: a reply without one is not a chat stream. */
  get sawData(): boolean {
    return this.seen
  }

  push(chunk: string): string[] {
    this.buffer += chunk
    const out: string[] = []
    let nl: number
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).replace(/\r$/, '')
      this.buffer = this.buffer.slice(nl + 1)
      this.line(line, out)
    }
    return out
  }

  end(): string[] {
    const out: string[] = []
    if (this.buffer) {
      this.line(this.buffer.replace(/\r$/, ''), out)
      this.buffer = ''
    }
    this.flush(out)
    return out
  }

  private line(line: string, out: string[]): void {
    if (line === '') return this.flush(out)
    if (!line.startsWith('data:')) return // event:, id:, retry: and comments
    this.seen = true
    const v = line.slice(5)
    this.data.push(v.startsWith(' ') ? v.slice(1) : v)
  }

  private flush(out: string[]): void {
    if (this.data.length) out.push(this.data.join('\n'))
    this.data = []
  }
}

export interface ToolCallDelta {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
  extra_content?: unknown
}

export interface JoinedCall {
  id: string
  name: string
  arguments: string
  extra?: unknown
}

interface Slot {
  id: string
  name: string
  args: string
  extra: unknown
}

/** Puts the pieces of streamed tool calls back together. */
export class ToolCallJoiner {
  private slots: Slot[] = []
  private byIndex = new Map<number, Slot>()

  add(deltas: readonly ToolCallDelta[]): void {
    for (const d of deltas) {
      const atIndex = d.index !== undefined ? this.byIndex.get(d.index) : undefined
      let slot: Slot | undefined
      if (atIndex && d.id && atIndex.id && atIndex.id !== d.id)
        slot = undefined // index reused by a new call (Gemini)
      else if (atIndex) slot = atIndex
      else if (d.id) slot = this.slots.find((s) => s.id === d.id)
      else if (d.index === undefined) slot = this.slots.at(-1) // neither: continues the last call
      if (!slot) this.slots.push((slot = { id: d.id ?? '', name: '', args: '', extra: undefined }))
      if (d.index !== undefined) this.byIndex.set(d.index, slot)
      if (d.id && !slot.id) slot.id = d.id
      if (d.function?.name && !slot.name) slot.name = d.function.name // names arrive whole
      if (d.function?.arguments) slot.args += d.function.arguments
      if (d.extra_content !== undefined && slot.extra === undefined) slot.extra = d.extra_content
    }
  }

  calls(): JoinedCall[] {
    return this.slots.map((s, i) => {
      const call: JoinedCall = { id: s.id || `call_${i + 1}`, name: s.name, arguments: s.args }
      if (s.extra !== undefined) call.extra = s.extra
      return call
    })
  }
}

export interface ChatUsage {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number } | null
}

export function sumChatUsage(rounds: readonly ChatUsage[]): TokenTotals {
  const totals: TokenTotals = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  for (const u of rounds) {
    const cached = u.prompt_tokens_details?.cached_tokens ?? 0
    totals.input += (u.prompt_tokens ?? 0) - cached
    totals.cacheRead += cached
    totals.output += u.completion_tokens ?? 0
  }
  return totals
}
