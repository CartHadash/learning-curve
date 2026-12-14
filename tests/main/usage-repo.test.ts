import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { UsageRepo, type UsageCallRow } from '../../src/main/db/usage-repo'

let db: Db
let repo: UsageRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new UsageRepo(db)
})

const call = (at: string): UsageCallRow => ({
  at,
  job: 'lesson',
  model: 'm',
  effort: null,
  input: 1,
  cacheRead: 2,
  cacheWrite: 3,
  output: 4,
  ms: 10,
  error: null,
  weekBefore: null,
  weekAfter: null,
  lesson: null
})

describe('UsageRepo', () => {
  it('prune keeps 180 days', () => {
    const now = new Date('2026-12-05T12:00:00Z')
    const days = (n: number): string => new Date(now.getTime() - n * 86_400_000).toISOString()
    repo.addCall(call(days(181)))
    repo.addCall(call(days(179)))
    db.prepare("INSERT INTO usage_events (at, name) VALUES (?, 'welcome-shown')").run(days(200))
    db.prepare("INSERT INTO usage_events (at, name) VALUES (?, 'signed-in')").run(days(1))
    repo.count('lesson-started')
    repo.prune(now)
    expect(repo.calls().map((c) => c.at)).toEqual([days(179)])
    expect(repo.events().map((e) => e.name)).toEqual(['signed-in'])
    expect(repo.counters()).toHaveLength(2)
  })

  it('counts a feature in total and for its ISO week', () => {
    repo.count('code-check')
    repo.count('code-check')
    const names = repo.counters().map((c) => c.name)
    expect(names).toContain('code-check')
    expect(names.some((n) => /^code-check@\d{4}-W\d{2}$/.test(n))).toBe(true)
    expect(repo.counters().every((c) => c.count === 2)).toBe(true)
  })
})
