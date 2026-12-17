import { describe, expect, it } from 'vitest'
import { SseLines, ToolCallJoiner, sumChatUsage } from '../../src/core/ai/chat-stream'

describe('SseLines', () => {
  it('tells whether any data line came at all (review 2026-12-17)', () => {
    const page = new SseLines()
    page.push('<html>\n<body>Sign in</body>\n')
    page.end()
    expect(page.sawData).toBe(false)
    const stream = new SseLines()
    stream.push(': keep-alive\n\ndata: [DONE]\n\n')
    expect(stream.sawData).toBe(true)
  })
  it('joins events split across chunks', () => {
    const s = new SseLines()
    expect(s.push('data: {"a":1}\n\nda')).toEqual(['{"a":1}'])
    expect(s.push('ta: 2\n\n')).toEqual(['2'])
  })
  it('handles CRLF', () => {
    expect(new SseLines().push('data: x\r\n\r\ndata: y\r\n\r\n')).toEqual(['x', 'y'])
  })
  it('ignores comments, event, id and retry lines', () => {
    const s = new SseLines()
    expect(s.push(': OPENROUTER PROCESSING\n\n')).toEqual([])
    expect(s.push('event: ping\nid: 4\nretry: 10\ndata: z\n\n')).toEqual(['z'])
  })
  it('returns two events in one chunk', () => {
    expect(new SseLines().push('data: 1\n\ndata: 2\n\n')).toEqual(['1', '2'])
  })
  it('joins several data lines with a newline', () => {
    expect(new SseLines().push('data: a\ndata: b\n\n')).toEqual(['a\nb'])
  })
  it('flushes a last event on end', () => {
    const s = new SseLines()
    expect(s.push('data: x')).toEqual([])
    expect(s.end()).toEqual(['x'])
  })
  it('returns [DONE] like any payload', () => {
    expect(new SseLines().push('data: [DONE]\n\n')).toEqual(['[DONE]'])
  })
})

describe('ToolCallJoiner', () => {
  it('joins OpenAI-style argument pieces', () => {
    const j = new ToolCallJoiner()
    j.add([{ index: 0, id: 'a', function: { name: 'ask_check', arguments: '' } }])
    j.add([{ index: 0, function: { arguments: '{"q' } }])
    j.add([{ index: 0, function: { arguments: '":1}' } }])
    expect(j.calls()).toEqual([{ id: 'a', name: 'ask_check', arguments: '{"q":1}' }])
  })
  it('keeps two calls interleaved by index apart, in order', () => {
    const j = new ToolCallJoiner()
    j.add([{ index: 0, id: 'a', function: { name: 'x', arguments: '{"a"' } }])
    j.add([{ index: 1, id: 'b', function: { name: 'y', arguments: '{"b"' } }])
    j.add([{ index: 0, function: { arguments: ':1}' } }])
    j.add([{ index: 1, function: { arguments: ':2}' } }])
    expect(j.calls()).toEqual([
      { id: 'a', name: 'x', arguments: '{"a":1}' },
      { id: 'b', name: 'y', arguments: '{"b":2}' }
    ])
  })
  it('separates Gemini-style whole calls that reuse index 0', () => {
    const j = new ToolCallJoiner()
    j.add([{ index: 0, id: 'g1', function: { name: 'x', arguments: '{}' } }])
    j.add([{ index: 0, id: 'g2', function: { name: 'y', arguments: '{"k":1}' } }])
    expect(j.calls().map((c) => [c.id, c.name, c.arguments])).toEqual([
      ['g1', 'x', '{}'],
      ['g2', 'y', '{"k":1}']
    ])
  })
  it('appends pieces with neither index nor id to the last call', () => {
    const j = new ToolCallJoiner()
    j.add([{ id: 'a', function: { name: 'x', arguments: '{"q"' } }])
    j.add([{ function: { arguments: ':1}' } }])
    expect(j.calls()).toEqual([{ id: 'a', name: 'x', arguments: '{"q":1}' }])
  })
  it('names an id-less call call_<n>', () => {
    const j = new ToolCallJoiner()
    j.add([{ index: 0, function: { name: 'x', arguments: '{}' } }])
    expect(j.calls()[0].id).toBe('call_1')
  })
  it('keeps extra_content from the first delta', () => {
    const j = new ToolCallJoiner()
    j.add([
      { index: 0, id: 'a', function: { name: 'x', arguments: '{}' }, extra_content: { sig: 1 } }
    ])
    expect(j.calls()[0].extra).toEqual({ sig: 1 })
  })
})

describe('sumChatUsage', () => {
  it('takes cached tokens out of the input and sums rounds', () => {
    expect(
      sumChatUsage([
        { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } },
        { prompt_tokens: 120, completion_tokens: 5 }
      ])
    ).toEqual({ input: 180, cacheRead: 40, cacheWrite: 0, output: 15 })
  })
})
