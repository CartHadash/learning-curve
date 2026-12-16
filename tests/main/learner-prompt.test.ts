import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'

class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    req.onText('Hello.')
    await req.onToolCall('ask_check', {
      words: 'Here is the next one.',
      kind: 'choice',
      prompt: 'Which?',
      options: ['a', 'b'],
      correctIndex: 0,
      explanation: 'Because.'
    })
    return { sessionId: 'sdk1' }
  }
}

let repo: SessionsRepo
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
})

const runner = (backend: ModelBackend, learner?: () => string | null): TurnRunner =>
  new TurnRunner({ repo, backend, emit: () => undefined, systemPrompt: 'SYSTEM', learner })

describe('the learner profile reaches the teacher (first-run setup 2026-12-04)', () => {
  it('the learner summary ends the lesson prompt and is the same on every turn', async () => {
    const backend = new FakeBackend()
    const s = repo.createSession('Goal', 'sonnet')
    const r = runner(backend, () => 'An IB student who likes worked examples.')
    await r.start(s.id)
    const c = repo.pendingCheck(s.id)!
    await r.answer(s.id, c.id, { choiceIndex: 0, confidence: 95 })
    expect(backend.calls.length).toBeGreaterThanOrEqual(2)
    const expected = 'SYSTEM\n\n---\n\n## The learner\n\nAn IB student who likes worked examples.'
    for (const call of backend.calls) expect(call.systemPrompt).toBe(expected)
  })

  it('no learner section without a summary', async () => {
    for (const learner of [undefined, () => null, () => '']) {
      const backend = new FakeBackend()
      const s = repo.createSession('Goal', 'sonnet')
      await runner(backend, learner).start(s.id)
      expect(backend.calls[0].systemPrompt).toBe('SYSTEM')
    }
  })
})
