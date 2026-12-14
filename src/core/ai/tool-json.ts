/** The lesson tools as plain JSON Schema for OpenAI-compatible services, and checks of what comes back. */
import { z } from 'zod'
import { TOOL_DESCRIPTIONS, TOOL_SHAPES, type ToolName } from '../engine/tool-schemas'

export interface ChatTool {
  type: 'function'
  function: { name: ToolName; description: string; parameters: Record<string, unknown> }
}

const NOISE_KEYS = new Set(['$schema', 'additionalProperties'])

/** Drops keys some services reject: `$schema`, `additionalProperties`, and zod's `.int()` bounds. */
function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip)
  if (node === null || typeof node !== 'object') return node
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node)) {
    if (NOISE_KEYS.has(k)) continue
    if ((k === 'minimum' || k === 'maximum') && Math.abs(Number(v)) === Number.MAX_SAFE_INTEGER)
      continue
    out[k] = strip(v)
  }
  return out
}

const objectFor = (name: ToolName): z.ZodObject => z.object(TOOL_SHAPES[name])

export function toolJsonSchema(name: ToolName): Record<string, unknown> {
  const raw = z.toJSONSchema(objectFor(name), { io: 'input', unrepresentable: 'any' })
  return strip(raw) as Record<string, unknown>
}

export function chatTools(names: readonly ToolName[]): ChatTool[] {
  return names.map((name) => ({
    type: 'function',
    function: { name, description: TOOL_DESCRIPTIONS[name], parameters: toolJsonSchema(name) }
  }))
}

export function validateToolArgs(
  name: ToolName,
  args: unknown
): { ok: true; value: unknown } | { ok: false; error: string } {
  const r = objectFor(name).safeParse(args)
  return r.success ? { ok: true, value: r.data } : { ok: false, error: z.prettifyError(r.error) }
}

/** A streamed call's arguments text; a call with no arguments sends nothing at all. */
export function parseToolArgs(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text.trim()) return { ok: true, value: {} }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}
