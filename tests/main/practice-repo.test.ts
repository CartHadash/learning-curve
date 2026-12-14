import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { PracticeRepo, type NewProblem } from '../../src/main/db/practice-repo'

let sessions: SessionsRepo
let practice: PracticeRepo
let sid: string

const p = (prompt: string): NewProblem => ({
  mode: 'recall',
  kind: 'choice',
  prompt,
  options: ['a', 'b'],
  correctIndex: 1,
  modelSolution: 'It is b, because of the normal.',
  targetIds: [3]
})

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  practice = new PracticeRepo(db)
  sid = sessions.createSession('Vectors', 'sonnet', 'medium', 'practice', [3]).id
})

describe('PracticeRepo', () => {
  it('practice sessions keep their kind and targets', () => {
    expect(sessions.getSession(sid)).toMatchObject({ kind: 'practice', targets: [3] })
    expect(sessions.createSession('Lesson', 'sonnet')).toMatchObject({
      kind: 'lesson',
      targets: []
    })
  })

  it('stores a problem with its hidden solution and returns it in order', () => {
    const a = practice.addProblem(sid, 2, p('First'))
    practice.answer(a.id, { choiceIndex: 1 })
    practice.addHint(a.id, 2, 'Look at the coefficients.')
    practice.endProblem(a.id, 'right', { whatWorked: 'Read the normal off.' })
    practice.addProblem(sid, 4, p('Second'))
    const all = practice.listProblems(sid)
    expect(all.map((x) => [x.seq, x.prompt])).toEqual([
      [1, 'First'],
      [2, 'Second']
    ])
    expect(all[0]).toMatchObject({
      modelSolution: 'It is b, because of the normal.',
      answer: { choiceIndex: 1 },
      hints: [{ level: 2, text: 'Look at the coefficients.' }],
      verdict: 'right',
      whatWorked: 'Read the normal off.'
    })
    expect(all[0].endedAt).toBeTruthy()
  })

  it('only one problem is open at a time', () => {
    const a = practice.addProblem(sid, 2, p('First'))
    expect(practice.openProblem(sid)?.id).toBe(a.id)
    practice.endProblem(a.id, 'wrong', { firstBreak: 'Took the constant as the normal.' })
    expect(practice.openProblem(sid)).toBeNull()
    expect(() => {
      practice.addProblem(sid, 4, p('Second'))
      practice.addProblem(sid, 5, p('Third'))
    }).toThrow(/open/i)
  })

  it('rollback removes problems posed after the checkpoint', () => {
    const a = practice.addProblem(sid, 2, p('First'))
    practice.answer(a.id, { choiceIndex: 0 })
    practice.endProblem(a.id, 'wrong', { firstBreak: 'Picked a.' })
    practice.addProblem(sid, 6, p('Later'))
    practice.rollbackTo(sid, 4)
    expect(practice.listProblems(sid).map((x) => x.prompt)).toEqual(['First'])
  })
})

describe('PracticeRepo: code problems', () => {
  it("keeps a code problem's language and practice database", () => {
    const a = practice.addProblem(sid, 2, {
      ...p('Select the cities'),
      kind: 'code',
      options: undefined,
      correctIndex: undefined,
      code: { language: 'sql', setup: 'CREATE TABLE c (name TEXT);' }
    })
    expect(practice.get(a.id)!.code).toEqual({
      language: 'sql',
      setup: 'CREATE TABLE c (name TEXT);'
    })
  })
})
