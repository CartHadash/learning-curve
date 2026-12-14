import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  readLearning,
  readLearningOrEmpty,
  type LearningDeps
} from '../../src/main/brief/learning-source'
import { addDays } from '../../src/core/review/schedule'
import { localDate } from '../../src/core/common/dates'
import type { Source } from '../../src/core/graph/types'

let db: ReturnType<typeof openDatabase>
let graph: GraphRepo
let reviews: ReviewsRepo
let sessions: SessionsRepo

const now = new Date(2026, 11, 5, 15, 0, 0)
const today = localDate(now)
const noon = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12).toISOString()
}
const deps = (examTools = true): LearningDeps => ({
  graph,
  reviews,
  sessions,
  examTools: () => examTools
})

function idea(
  text: string,
  daysAgo: number,
  name?: string,
  at = 0,
  source: Source = { kind: 'session', sourceId: 's' }
): number {
  const id = graph.addProposition(text, source).id
  if (name) db.prepare('UPDATE propositions SET name = ? WHERE id = ?').run(name, id)
  const when = new Date(noon(addDays(today, -daysAgo))).getTime() + at
  db.prepare('UPDATE propositions SET created_at = ? WHERE id = ?').run(
    new Date(when).toISOString(),
    id
  )
  return id
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  reviews = new ReviewsRepo(db)
  sessions = new SessionsRepo(db)
})

describe('readLearning', () => {
  it("lists only yesterday's ideas, by name, and ignores one older than a week", () => {
    idea('Yesterday idea text.', 1, 'Yesterday idea')
    idea('Today idea text.', 0, 'Today idea')
    const v = readLearning(deps(), today)
    expect(v.learned).toEqual({ day: addDays(today, -1), names: ['Yesterday idea'] })
    const old = readLearning(deps(), addDays(today, 10))
    expect(old.learned).toBeNull()
  })

  it("doesn't count ideas taken from a library file as learned, unless a lesson taught them too", () => {
    const file: Source = { kind: 'file', sourceId: '7' }
    idea('From the textbook only.', 1, 'Textbook idea', 0, file)
    idea('Taught in a lesson.', 1, 'Lesson idea', 1000)
    const both = idea('In the textbook and a lesson.', 1, 'Both', 2000, file)
    graph.addSource(both, { kind: 'session', sourceId: 's2' })
    expect(readLearning(deps(), today).learned?.names).toEqual(['Lesson idea', 'Both'])
  })

  it('with only file ideas in the week, nothing counts as learned', () => {
    idea('From the textbook only.', 1, 'Textbook idea', 0, { kind: 'file', sourceId: '7' })
    expect(readLearning(deps(), today).learned).toBeNull()
  })

  it('keeps the chosen day oldest first', () => {
    idea('Second made. More.', 1, 'Second', 2000)
    idea('First made. More.', 1, 'First', 1000)
    expect(readLearning(deps(), today).learned?.names).toEqual(['First', 'Second'])
  })

  it('names an unnamed idea by its first sentence', () => {
    idea('Vectors add tip to tail. They also scale.', 1)
    expect(readLearning(deps(), today).learned?.names).toEqual(['Vectors add tip to tail'])
  })

  it('counts an old idea with no reviews as fading', () => {
    idea('Old idea text.', 30, 'Old idea')
    const v = readLearning(deps(), today)
    expect(v.fading.count).toBe(1)
    expect(v.fading.names).toEqual(['Old idea'])
  })

  it('picks the open lesson, not a later archived one, with its step', () => {
    const open = sessions.createSession('Planes', 'sonnet')
    sessions.updateSession(open.id, {
      phase: 'teaching',
      plan: [
        { id: 'n1', title: 'Normals', dependsOn: [], status: 'done' },
        { id: 'n2', title: 'Distance', dependsOn: ['n1'], status: 'current' }
      ],
      currentNodeId: 'n2'
    })
    const old = sessions.createSession('Old lesson', 'sonnet')
    sessions.updateSession(old.id, { phase: 'teaching' })
    sessions.setArchived(old.id, true)
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(
      new Date(2026, 11, 4, 12).toISOString(),
      open.id
    )
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(
      new Date(2026, 11, 5, 12).toISOString(),
      old.id
    )
    const v = readLearning(deps(), today)
    expect(v.openLesson?.step).toEqual({ n: 2, total: 2, title: 'Distance' })
    expect(v.openLesson?.recent).toBe(true)
  })

  it('names the newest next idea', () => {
    graph.addNextIdea({ name: 'Skew lines', text: 'Distance between skew lines', after: [] }, null)
    expect(readLearning(deps(), today).nextIdea).toBe('Skew lines')
  })

  it('passes exam tools through', () => {
    expect(readLearning(deps(false), today).examTools).toBe(false)
  })
})

describe('readLearningOrEmpty', () => {
  it('falls back to an empty view, keeping exam tools, and logs the error when reading fails', () => {
    const broken = {
      ...deps(false),
      graph: {
        learnedBetween: () => {
          throw new Error('database is locked')
        }
      } as unknown as GraphRepo
    }
    const log = vi.fn()
    const v = readLearningOrEmpty(broken, today, log)
    expect(v).toEqual({
      learned: null,
      fading: { count: 0, names: [] },
      openLesson: null,
      nextIdea: null,
      examTools: false
    })
    expect(log).toHaveBeenCalledOnce()
    expect(String(log.mock.calls[0][0])).toContain('database is locked')
  })

  it('reads as usual when nothing fails', () => {
    idea('Yesterday idea text.', 1, 'Yesterday idea')
    const log = vi.fn()
    expect(readLearningOrEmpty(deps(), today, log)).toEqual(readLearning(deps(), today))
    expect(log).not.toHaveBeenCalled()
  })
})
