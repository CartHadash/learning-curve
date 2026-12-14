import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { SlipsRepo, type NewSlip } from '../../src/main/db/slips-repo'

// Made-up data only.
let db: Db
let sessions: SessionsRepo
let slips: SlipsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  slips = new SlipsRepo(db)
})

const slip = (over: Partial<NewSlip> = {}): NewSlip => ({
  source: 'tutor',
  kind: 'misread',
  what: 'Read 3 as 8.',
  fix: null,
  sessionId: null,
  stepId: null,
  model: 'sonnet',
  provider: 'claude-sub',
  replyExcerpt: null,
  messageId: null,
  ...over
})

describe('SlipsRepo', () => {
  it('lists newest first with the lesson name, and deletes', () => {
    const s = sessions.createSession('Vectors in made-up space', 'sonnet')
    sessions.updateSession(s.id, { shortTitle: 'Vectors' })
    const a = slips.add(slip({ sessionId: s.id }), new Date('2026-12-01T10:00:00Z'))
    const b = slips.add(slip({ kind: 'wrong' }), new Date('2026-12-02T10:00:00Z'))
    expect(slips.list().map((x) => x.id)).toEqual([b.id, a.id])
    expect(slips.list()[1].lesson).toBe('Vectors')
    expect(slips.list()[0].lesson).toBeNull()
    slips.delete(a.id)
    expect(slips.list().map((x) => x.id)).toEqual([b.id])
  })
  it('cuts texts to their limits and keeps one line', () => {
    const r = slips.add(
      slip({ what: `a\nb ${'x'.repeat(400)}`, fix: 'y'.repeat(400), replyExcerpt: 'z'.repeat(900) })
    )
    expect(r.what.startsWith('a b')).toBe(true)
    expect(r.what.length).toBe(300)
    expect(r.fix!.length).toBe(300)
    expect(r.replyExcerpt!.length).toBe(600)
  })
  it('keeps a slip when its lesson is deleted', () => {
    const s = sessions.createSession('Made-up', 'sonnet')
    slips.add(slip({ sessionId: s.id }))
    sessions.deleteSession(s.id)
    expect(slips.list()).toHaveLength(1)
    expect(slips.list()[0]).toMatchObject({ sessionId: null, lesson: null })
  })
  it('marks, notes and unmarks his flags per reply', () => {
    const s = sessions.createSession('Made-up', 'sonnet')
    const m = sessions.appendMessage(s.id, 'teacher', 'Two plus two is five.')
    const r = slips.add(
      slip({ source: 'learner', kind: 'wrong', what: '', sessionId: s.id, messageId: m.id })
    )
    expect(slips.flagged(s.id)).toEqual([m.id])
    expect(slips.byMessage(m.id)?.id).toBe(r.id)
    expect(slips.setNote(r.id, 'It is four')!.what).toBe('It is four')
    expect(slips.message(m.id)).toEqual({
      sessionId: s.id,
      role: 'teacher',
      markdown: 'Two plus two is five.'
    })
    slips.unflag(m.id)
    expect(slips.flagged(s.id)).toEqual([])
  })
})
