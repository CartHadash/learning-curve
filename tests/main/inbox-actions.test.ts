import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { InboxRepo } from '../../src/main/db/inbox-repo'
import { toPaper } from '../../src/main/inbox/actions'
import type { QuestionPart } from '../../src/core/papers/types'

let papers: PapersRepo
let inbox: InboxRepo
let paperId: string
let q1: string
let q2: string
const part: QuestionPart = { label: 'a', prompt: 'P', marks: 3, kind: 'math', scheme: [] }

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  inbox = new InboxRepo(db)
  const p = papers.createPaper({
    title: 'Made-up',
    description: '',
    subject: 'Math AA HL',
    paper: 'Paper 1',
    topics: [],
    minutes: 20,
    calculator: false,
    mix: 'new',
    model: 'sonnet',
    effort: 'low'
  })
  paperId = p.id
  q1 = papers.addPaperQuestion(p.id, {
    topic: 'T',
    parts: [part],
    pastQuestionId: null,
    source: null
  }).id
  q2 = papers.addPaperQuestion(p.id, {
    topic: 'T',
    parts: [part],
    pastQuestionId: null,
    source: null
  }).id
  papers.setPaperStatus(p.id, 'ready')
})

describe('attempt photos', () => {
  it('addAttemptPhotos adds photos per question and refuses a fifth', () => {
    const a = papers.startAttempt(paperId, 'print')
    papers.addAttemptPhotos(a.id, { [q1]: ['/u/1.jpg', '/u/2.jpg'], [q2]: ['/u/3.jpg'] })
    papers.addAttemptPhotos(a.id, { [q1]: ['/u/4.jpg', '/u/5.jpg'] })
    expect(papers.getAttempt(a.id)!.photos).toEqual({
      [q1]: ['/u/1.jpg', '/u/2.jpg', '/u/4.jpg', '/u/5.jpg'],
      [q2]: ['/u/3.jpg']
    })
    expect(() => papers.addAttemptPhotos(a.id, { [q1]: ['/u/6.jpg'] })).toThrow(
      /Question 1 already has 4 photos/
    )
    papers.setAttemptStatus(a.id, 'submitted')
    expect(() => papers.addAttemptPhotos(a.id, { [q2]: ['/u/7.jpg'] })).toThrow(/handed in/)
  })
})

describe('toPaper', () => {
  it('reuses the open print attempt and marks the item used', () => {
    const open = papers.startAttempt(paperId, 'print')
    const id = inbox.addFiles(null, { folder: '/in', kind: 'photos', subjectId: null }, [
      { path: '/in/a.jpg', upload: '/u/a.jpg', at: 1 },
      { path: '/in/b.jpg', upload: '/u/b.jpg', at: 2 }
    ])
    const r = toPaper({ papers, inbox }, id, paperId, [
      { upload: '/u/a.jpg', questionId: q1 },
      { upload: '/u/b.jpg', questionId: q2 }
    ])
    expect(r.attemptId).toBe(open.id)
    expect(papers.getAttempt(open.id)!.photos).toEqual({ [q1]: ['/u/a.jpg'], [q2]: ['/u/b.jpg'] })
    expect(inbox.get(id)!.status).toBe('used')
    // With no open print attempt, a new one is started.
    papers.setAttemptStatus(open.id, 'submitted')
    const id2 = inbox.addFiles(null, { folder: '/in', kind: 'photos', subjectId: null }, [
      { path: '/in/c.jpg', upload: '/u/c.jpg', at: 3 }
    ])
    const r2 = toPaper({ papers, inbox }, id2, paperId, [{ upload: '/u/c.jpg', questionId: q1 }])
    expect(r2.attemptId).not.toBe(open.id)
    // Only the item's own photos, on this paper's questions.
    expect(() =>
      toPaper({ papers, inbox }, id2, paperId, [{ upload: '/u/zzz.jpg', questionId: q1 }])
    ).toThrow(/not in this inbox item/)
    expect(() =>
      toPaper({ papers, inbox }, id2, paperId, [{ upload: '/u/c.jpg', questionId: 'nope' }])
    ).toThrow(/question/)
    // Too many photos for one question: refused before any attempt is started.
    papers.setAttemptStatus(r2.attemptId, 'submitted')
    const five = Array.from({ length: 5 }, (_, i) => ({
      path: `/in/f${i}.jpg`,
      upload: `/u/f${i}.jpg`,
      at: 10 + i
    }))
    const id3 = inbox.addFiles(null, { folder: '/in', kind: 'photos', subjectId: null }, five)
    const before = papers.attemptsFor(paperId).length
    expect(() =>
      toPaper(
        { papers, inbox },
        id3,
        paperId,
        five.map((f) => ({ upload: f.upload, questionId: q1 }))
      )
    ).toThrow(/at most 4 photos/)
    expect(papers.attemptsFor(paperId).length).toBe(before)
  })
})
