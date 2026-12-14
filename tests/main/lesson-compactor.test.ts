import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { LessonCompactor } from '../../src/main/engine/lesson-compactor'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'

// A made-up lesson.
let repo: SessionsRepo
let sessionId: string
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  const s = repo.createSession('Numpy and pandas for ML', 'sonnet')
  sessionId = s.id
  repo.updateSession(s.id, {
    phase: 'teaching',
    plan: [
      { id: 'n1', title: 'Arrays', dependsOn: [], status: 'done' },
      { id: 'n2', title: 'groupby', dependsOn: ['n1'], status: 'current' }
    ],
    currentNodeId: 'n2',
    notes: 'Earlier notes: he knows axis=0.',
    notesSeq: 0
  })
  repo.appendMessage(s.id, 'teacher', 'groupby splits the rows by a key.')
})

const backend = (reply: string, calls: TurnRequest[]): ModelBackend => ({
  async runTurn(req) {
    calls.push(req)
    req.onText(reply)
    return { sessionId: 'x' }
  }
})

describe('LessonCompactor', () => {
  it('asks Haiku, without tools, for notes on the whole lesson so far', async () => {
    const calls: TurnRequest[] = []
    const c = new LessonCompactor({
      repo,
      backend: backend('He knows arrays. Now on groupby; mixes up agg and transform.', calls)
    })
    const notes = await c.notes(sessionId, new AbortController().signal)
    expect(notes).toBe('He knows arrays. Now on groupby; mixes up agg and transform.')
    expect(calls[0]).toMatchObject({ model: 'haiku', toolless: true, resumeId: null })
    expect(calls[0].job).toMatchObject({ kind: 'compact', sessionId })
    // Earlier notes, the plan with where he is, and what happened since all go in.
    expect(calls[0].text).toContain('Earlier notes: he knows axis=0.')
    expect(calls[0].text).toContain('groupby splits the rows by a key.')
    expect(calls[0].text).toMatch(/groupby \(current\)/)
  })

  it('refuses notes that are too short to stand in for a lesson', async () => {
    const c = new LessonCompactor({ repo, backend: backend('ok', []) })
    await expect(c.notes(sessionId, new AbortController().signal)).rejects.toThrow()
  })
})
