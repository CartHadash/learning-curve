import { describe, expect, it } from 'vitest'
import {
  chatTools,
  parseToolArgs,
  toolJsonSchema,
  validateToolArgs
} from '../../src/core/ai/tool-json'
import { TOOL_DESCRIPTIONS, TOOL_SHAPES, type ToolName } from '../../src/core/engine/tool-schemas'

describe('toolJsonSchema', () => {
  it.each(Object.keys(TOOL_SHAPES) as ToolName[])('%s is a plain object schema', (name) => {
    const s = toolJsonSchema(name)
    expect(s.type).toBe('object')
    expect(s.properties).toBeTruthy()
    const text = JSON.stringify(s)
    expect(text).not.toContain('$schema')
    expect(text).not.toContain('additionalProperties')
    expect(text).not.toContain('9007199254740991')
  })
})

describe('chatTools', () => {
  it('wraps each tool with its description', () => {
    const [tool] = chatTools(['ask_check'])
    expect(tool.type).toBe('function')
    expect(tool.function.name).toBe('ask_check')
    expect(tool.function.description).toBe(TOOL_DESCRIPTIONS.ask_check)
  })
})

describe('validateToolArgs', () => {
  it('rejects missing fields with a message', () => {
    const r = validateToolArgs('set_current_node', {})
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).not.toBe('')
  })
  it('accepts a valid ask_question payload', () => {
    const r = validateToolArgs('ask_question', {
      words: 'Here is the next one.',
      question: 'What is your goal?'
    })
    expect(r.ok).toBe(true)
  })
})

describe('parseToolArgs', () => {
  it('treats blank as an empty object', () => {
    expect(parseToolArgs('')).toEqual({ ok: true, value: {} })
    expect(parseToolArgs('  ')).toEqual({ ok: true, value: {} })
  })
  it('fails on broken JSON', () => {
    expect(parseToolArgs('{"a":').ok).toBe(false)
  })
  it('parses JSON', () => {
    expect(parseToolArgs('{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
  })
})
