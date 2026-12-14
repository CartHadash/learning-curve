import { describe, expect, it } from 'vitest'
import { completeView } from '../../src/renderer/src/lesson/sessionView'

describe('completeView', () => {
  it('fills in parts an older main process does not send, so the lesson still opens', () => {
    const v = completeView({
      session: { id: 's' },
      messages: [],
      checks: [],
      turn: { sessionId: 's', status: 'idle', pendingCheckId: null }
    })
    expect(v).toMatchObject({
      sideThreads: [],
      demos: [],
      sources: [],
      pageRefs: [],
      graphRun: null,
      problems: []
    })
  })

  it('keeps what was sent', () => {
    const v = completeView({
      session: { id: 's' },
      messages: [],
      checks: [],
      turn: {},
      sources: [{ fileId: 1 }]
    })
    expect(v.sources).toEqual([{ fileId: 1 }])
  })
})
