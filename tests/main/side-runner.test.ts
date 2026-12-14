import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import { SideRunner } from '../../src/main/engine/side-runner'
import type { TurnUpdate } from '../../src/shared/ipc'
import { withPersona } from '../../src/core/personas/persona'
import { builtInPersona } from '../../src/main/engine/personas'
import { personaLibrary } from '../fixtures/persona-library'

let repo: SessionsRepo
let updates: TurnUpdate[]
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
})

const backendThat = (
  fn: (req: TurnRequest) => Promise<void>
): ModelBackend & { calls: TurnRequest[] } => {
  const calls: TurnRequest[] = []
  return {
    calls,
    async runTurn(req) {
      calls.push(req)
      await fn(req)
      return { sessionId: 'side' }
    }
  }
}

describe('SideRunner', () => {
  it('answers a side question in a toolless, cheaper call and streams the answer', async () => {
    const s = repo.createSession('Distance from a point to a plane', 'sonnet')
    repo.appendMessage(s.id, 'teacher', 'The drop runs along the normal.')
    const backend = backendThat(async (req) => {
      req.onText('Because the normal ')
      req.onText('is perpendicular.')
    })
    const side = new SideRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SIDE'
    })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'along the normal', question: 'Why?' })

    expect(backend.calls[0].job.kind).toBe('side') // every Claude run names its job
    const call = backend.calls[0]
    expect(call.toolless).toBe(true)
    expect(call.model).toBe('haiku')
    expect(call.systemPrompt).toBe('SIDE')
    expect(call.text).toContain('"along the normal"')
    const [thread] = repo.listSideThreads(s.id)
    expect(thread.exchanges[0]).toMatchObject({
      question: 'Why?',
      answer: 'Because the normal is perpendicular.',
      status: 'done'
    })
    expect(updates.some((u) => u.kind === 'side-delta')).toBe(true)
  })

  it('a follow-up goes into the same thread with the earlier exchange as context', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = backendThat(async (req) => req.onText('ok'))
    const side = new SideRunner({ repo, backend, emit: () => undefined, systemPrompt: 'SIDE' })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'q', question: 'First?' })
    const threadId = repo.listSideThreads(s.id)[0].id
    await side.ask({ sessionId: s.id, threadId, anchorSeq: 1, quote: 'q', question: 'Second?' })
    expect(repo.listSideThreads(s.id)).toHaveLength(1)
    expect(backend.calls[1].text).toContain('First?')
  })

  it('on failure keeps the question and shows a plain-English error as the answer', async () => {
    const s = repo.createSession('Goal', 'sonnet')
    const backend = backendThat(async () => {
      throw new BackendError('quota', 'limit')
    })
    const side = new SideRunner({ repo, backend, emit: () => undefined, systemPrompt: 'SIDE' })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'q', question: 'Why?' })
    const ex = repo.listSideThreads(s.id)[0].exchanges[0]
    expect(ex.status).toBe('error')
    expect(ex.answer).toMatch(/usage limit/i)
  })
})

describe("side questions in the lesson's persona (tutor personas 2026-12-03)", () => {
  it("a side question asks in the lesson's persona, and follows a switch", async () => {
    const s = repo.createSession('Limits', 'sonnet', 'high', 'lesson', [], {
      persona: 'socratic|quick'
    })
    repo.appendMessage(s.id, 'teacher', 'A limit is where a function heads.')
    const backend = backendThat(async (req) => req.onText('Because.'))
    const side = new SideRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SIDE',
      personas: personaLibrary().lib
    })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'heads', question: 'Why?' })
    expect(backend.calls[0].systemPrompt).toBe(
      withPersona('SIDE', builtInPersona('socratic'), 'side')
    )
    repo.updateSession(s.id, { persona: 'hands-on' }, { touch: false })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'heads', question: 'And?' })
    expect(backend.calls[1].systemPrompt).toBe(
      withPersona('SIDE', builtInPersona('hands-on'), 'side')
    )
  })
})

describe('the real side prompt (teaching quality 2026-12-05)', () => {
  const count = (s: string, x: string): number => s.split(x).length - 1

  it('carries the writing rules by default', async () => {
    const s = repo.createSession('Limits', 'sonnet')
    repo.appendMessage(s.id, 'teacher', 'A limit is where a function heads.')
    const backend = backendThat(async (req) => req.onText('Because.'))
    const side = new SideRunner({ repo, backend, emit: (u) => updates.push(u) })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'heads', question: 'Why?' })
    expect(backend.calls[0].systemPrompt).toContain('# How to write')
  })

  it('a side turn names exactly one persona', async () => {
    const s = repo.createSession('Limits', 'sonnet', 'high', 'lesson', [], { persona: 'hands-on' })
    repo.appendMessage(s.id, 'teacher', 'A limit is where a function heads.')
    const backend = backendThat(async (req) => req.onText('Because.'))
    const side = new SideRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      personas: personaLibrary().lib
    })
    await side.ask({ sessionId: s.id, anchorSeq: 1, quote: 'heads', question: 'Why?' })
    const prompt = backend.calls[0].systemPrompt
    expect(count(prompt, 'Teaching persona:')).toBe(1)
    expect(count(prompt, '<persona>')).toBe(1)
  })
})
