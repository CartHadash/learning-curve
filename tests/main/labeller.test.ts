import { describe, expect, it } from 'vitest'
import { PaidLabeller } from '../../src/main/pipeline/labeller'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private replies: string[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    req.onText(this.replies.shift() ?? '')
    return { sessionId: 'x' }
  }
}

const topics = [
  { code: 'SL1.3', name: 'Made-up sequences' },
  { code: 'SL2.1', name: 'Made-up lines' }
]

describe('PaidLabeller', () => {
  it('sends a toolless haiku request with the topics and short snippets', async () => {
    const backend = new Fake(['a = SL1.3\nb = SL2.1\nc = none'])
    const labeller = new PaidLabeller({ backend })
    const got = await labeller.label(
      [
        { id: 'a', snippet: 'Find the tenth term of a made-up sequence.' },
        { id: 'b', snippet: 'x'.repeat(900) },
        { id: 'c', snippet: 'Something made up.' }
      ],
      topics
    )
    expect(labeller.name).toBe('paid')
    expect(got.by).toBe('paid')
    expect(got.labels).toEqual(
      new Map([
        ['a', 'SL1.3'],
        ['b', 'SL2.1']
      ])
    )
    expect(backend.calls).toHaveLength(1)
    const req = backend.calls[0]
    expect(req).toMatchObject({ toolless: true, model: 'haiku', effort: 'low', images: [] })
    expect(req.job.kind).toBe('file-label')
    expect(req.text).toContain('SL1.3: Made-up sequences')
    expect(req.text).toContain('SL2.1: Made-up lines')
    expect(req.text).not.toContain('x'.repeat(601))
    expect(req.text).toContain('x'.repeat(600))
    expect(req.systemPrompt.length).toBeGreaterThan(50)
  })

  it('makes one request per batch of forty', async () => {
    const items = Array.from({ length: 41 }, (_, i) => ({ id: `q${i}`, snippet: 'Made up.' }))
    const backend = new Fake(['q0 = SL1.3', 'q40 = SL2.1'])
    const got = await new PaidLabeller({ backend }).label(items, topics)
    expect(backend.calls).toHaveLength(2)
    expect(got.labels.get('q0')).toBe('SL1.3')
    expect(got.labels.get('q40')).toBe('SL2.1')
  })

  it('stops before the next batch when aborted', async () => {
    const items = Array.from({ length: 80 }, (_, i) => ({ id: `q${i}`, snippet: 'Made up.' }))
    const stop = new AbortController()
    const backend = new Fake(['q0 = SL1.3'])
    const orig = backend.runTurn.bind(backend)
    backend.runTurn = async (req) => {
      const r = await orig(req)
      stop.abort()
      return r
    }
    await expect(new PaidLabeller({ backend }).label(items, topics, stop.signal)).rejects.toThrow()
    expect(backend.calls).toHaveLength(1)
  })
})
