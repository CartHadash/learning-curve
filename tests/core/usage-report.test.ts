import { describe, expect, it } from 'vitest'
import { buildUsageReport, type UsageReportInput } from '../../src/core/usage/report'
import { emptyProfile, mergeProfile } from '../../src/core/profile/profile'
import type { UsageCallRow } from '../../src/main/db/usage-repo'

const NOW = new Date('2026-12-05T12:00:00Z')

const call = (over: Partial<UsageCallRow>): UsageCallRow => ({
  at: '2026-12-01T10:00:00.000Z',
  job: 'lesson',
  model: 'claude-sonnet-4-5',
  effort: 'medium',
  input: 10,
  cacheRead: 100,
  cacheWrite: 20,
  output: 5,
  ms: 1000,
  error: null,
  weekBefore: null,
  weekAfter: null,
  lesson: null,
  ...over
})

const input = (over: Partial<UsageReportInput> = {}): UsageReportInput => ({
  appVersion: '1.4.0',
  macos: '26.1',
  language: 'en',
  programmeKind: 'ib',
  subjectCount: 0,
  calls: [],
  events: [],
  counters: [],
  now: NOW,
  ...over
})

describe('buildUsageReport', () => {
  it('contains no text the person wrote', () => {
    const profile = mergeProfile(emptyProfile(), {
      programme: 'Zyxwvut Academy',
      programmeKind: 'ib',
      stage: 'Zyxwvut Academy year 2',
      subjects: [
        { name: 'Quokka Studies', level: 'HL', goal: 'Plinth42 by May' },
        { name: 'Quokka Studies II' }
      ],
      goals: 'Plinth42',
      summary: 'Writes to me at someone.private@example.com about Plinth42',
      files: [{ fileId: 3, subject: 'Quokka Studies' }]
    })
    // Every source of text the app holds, standing where a careless report could pick it up.
    const lessonId = 'lesson Plinth42 Secretnote.pdf someone.private@example.com'
    const report = buildUsageReport(
      input({
        // Wrong values smuggled in at run time are dropped, never copied through.
        programmeKind: profile.programme as never,
        language: 'Quokka Studies' as never,
        appVersion: 'Zyxwvut Academy',
        macos: 'Secretnote.pdf',
        subjectCount: profile.subjects.length,
        calls: [
          call({ lesson: lessonId }),
          call({ job: 'Plinth42 lesson', lesson: null, error: 'Secretnote.pdf' }),
          call({ model: 'someone.private@example.com', at: '2026-12-02T10:00:00.000Z' })
        ],
        events: [
          { at: '2026-12-01T09:00:00.000Z', name: 'welcome-shown' },
          { at: '2026-12-01T09:01:00.000Z', name: 'Plinth42' }
        ],
        counters: [
          { name: 'lesson-started', count: 2 },
          { name: 'Secretnote.pdf', count: 1 },
          { name: 'file-attached@2026-W49', count: 1 }
        ]
      })
    )
    const json = JSON.stringify(report)
    for (const secret of [
      'Zyxwvut',
      'Quokka',
      'Plinth42',
      'Secretnote',
      'someone.private',
      'example.com',
      lessonId
    ])
      expect(json).not.toContain(secret)
    expect(report.subjects).toBe(2)
    expect(report.programmeKind).toBeNull()
    expect(report.features['lesson-started']).toBe(2)
  })

  it('numbers lessons instead of naming them', () => {
    const report = buildUsageReport(
      input({
        calls: [
          call({ lesson: 'b-uuid', at: '2026-12-01T10:00:00.000Z' }),
          call({ lesson: 'a-uuid', at: '2026-12-01T11:00:00.000Z', input: 1 }),
          call({ lesson: 'b-uuid', at: '2026-12-01T12:00:00.000Z', output: 7 }),
          call({ job: 'side', lesson: null }),
          call({ lesson: 'c-uuid', at: '2026-12-02T10:00:00.000Z' })
        ]
      })
    )
    expect(report.byLesson).toEqual([
      { lesson: 1, runs: 2, input: 20, cacheRead: 200, cacheWrite: 40, output: 12 },
      { lesson: 2, runs: 1, input: 1, cacheRead: 100, cacheWrite: 20, output: 5 },
      { lesson: 3, runs: 1, input: 10, cacheRead: 100, cacheWrite: 20, output: 5 }
    ])
    expect(JSON.stringify(report)).not.toContain('uuid')
  })

  it('sums tokens by job and by week', () => {
    const report = buildUsageReport(
      input({
        calls: [
          // Monday 30 November and Friday 4 December 2026 share ISO week 49.
          call({ at: '2026-11-30T10:00:00.000Z', weekBefore: 10, weekAfter: 12 }),
          call({ at: '2026-12-04T10:00:00.000Z', job: 'side', ms: 500, weekAfter: 15 }),
          call({ at: '2026-12-04T11:00:00.000Z', job: 'side', input: null, output: null, ms: 250 }),
          // Sunday 29 November is still week 48.
          call({ at: '2026-11-29T10:00:00.000Z', job: 'graph', input: 3 })
        ]
      })
    )
    expect(report.byJob).toEqual([
      { job: 'side', runs: 2, input: 10, cacheRead: 200, cacheWrite: 40, output: 5, ms: 750 },
      { job: 'graph', runs: 1, input: 3, cacheRead: 100, cacheWrite: 20, output: 5, ms: 1000 },
      { job: 'lesson', runs: 1, input: 10, cacheRead: 100, cacheWrite: 20, output: 5, ms: 1000 }
    ])
    expect(report.byWeek).toEqual([
      {
        week: '2026-W48',
        input: 3,
        cacheRead: 100,
        cacheWrite: 20,
        output: 5,
        weekPercentMax: null
      },
      {
        week: '2026-W49',
        input: 20,
        cacheRead: 300,
        cacheWrite: 60,
        output: 10,
        weekPercentMax: 15
      }
    ])
  })

  it('setup minutes run from welcome-shown to setup-done', () => {
    const report = buildUsageReport(
      input({
        events: [
          { at: '2026-12-01T09:00:00.000Z', name: 'welcome-shown' },
          { at: '2026-12-01T09:01:00.000Z', name: 'sign-in-started' },
          { at: '2026-12-01T09:02:30.000Z', name: 'signed-in' },
          { at: '2026-12-01T09:03:00.000Z', name: 'conversation-started' },
          { at: '2026-12-01T09:07:30.000Z', name: 'setup-done' },
          // A later one (a correction) doesn't move the end.
          { at: '2026-12-01T09:20:00.000Z', name: 'setup-done' }
        ]
      })
    )
    expect(report.setup).toEqual({ minutes: 7.5, ended: 'done' })
  })

  it('an unfinished setup says so', () => {
    const unfinished = buildUsageReport(
      input({
        events: [
          { at: '2026-12-01T09:00:00.000Z', name: 'welcome-shown' },
          { at: '2026-12-01T09:01:00.000Z', name: 'sign-in-started' }
        ]
      })
    )
    expect(unfinished.setup).toEqual({ minutes: null, ended: 'unfinished' })
    const skipped = buildUsageReport(
      input({
        events: [
          { at: '2026-12-01T09:00:00.000Z', name: 'welcome-shown' },
          { at: '2026-12-01T09:02:00.000Z', name: 'setup-skipped' }
        ]
      })
    )
    expect(skipped.setup).toEqual({ minutes: null, ended: 'skipped' })
    // An install that never saw setup (his own) has nothing to say about it.
    expect(buildUsageReport(input()).setup).toEqual({ minutes: null, ended: null })
  })
})

describe('flashcards feature', () => {
  it('is listed, at 0 when nothing was counted', () => {
    const report = buildUsageReport(input({}))
    expect(report.features['flashcards-started']).toBe(0)
  })
})
