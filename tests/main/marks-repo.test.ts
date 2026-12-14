import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { MarksRepo } from '../../src/main/db/marks-repo'
import { parseTrackerExport } from '../../src/core/marks/tracker-import'
import { trackerExport } from '../fixtures/tracker-export'

let db: Db
let marks: MarksRepo
const known = new Set(['g_line', 'n_seq', 'c_der', 'n_cx'])

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  marks = new MarksRepo(db)
})

const count = (table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

describe('MarksRepo', () => {
  it('importTracker stores results, topic marks, notes and assessments, and a second import changes nothing', () => {
    const r = marks.importTracker(parseTrackerExport(trackerExport(), known))
    expect(r).toEqual({ papers: 2, notes: 2, assessments: 1 })
    const results = marks.results('math-aa-hl')
    expect(results.map((x) => x.name)).toEqual(['Paper 2 (30 min)', 'Paper 1 (20 min)'])
    expect(results[1].topics).toEqual([
      { topicId: 'g_line', got: 2, max: 4 },
      { topicId: 'n_seq', got: 12, max: 16 }
    ])
    expect(marks.notes().find((n) => n.topicId === 'g_line')).toMatchObject({
      may: 'weak',
      severity: 2
    })
    expect(marks.assessments('math-aa-hl')[0].name).toBe('Autumn mock')
    const before = ['results', 'result_topics', 'topic_notes', 'assessments'].map(count)
    const id = results[1].id

    const changed = trackerExport()
    changed.papers['P1-20'].got = 15
    marks.importTracker(parseTrackerExport(changed, known))
    expect(['results', 'result_topics', 'topic_notes', 'assessments'].map(count)).toEqual(before)
    const again = marks.results('math-aa-hl').find((x) => x.sourceId === 'P1-20')!
    expect(again.id).toBe(id)
    expect(again.got).toBe(15)
  })
})

describe('recordAttempt', () => {
  const attempt = {
    attemptId: 'att-1',
    subjectId: 'math-aa-hl',
    name: 'Made-up paper',
    date: '2026-11-10',
    got: 5,
    max: 7,
    tAllowed: 20,
    tUsed: 18,
    calc: 'none',
    timed: true,
    well: null,
    parts: [
      { topicId: 'g_plane', awarded: 3, marks: 4, pattern: 'rounding' },
      { topicId: 'g_plane', awarded: 2, marks: 2, pattern: null },
      { topicId: null, awarded: 0, marks: 1, pattern: 'time' }
    ]
  }

  it('stores the result, marks by topic and mistakes, and replaces them on a second confirm', () => {
    const id = marks.recordAttempt(attempt)
    const r = marks.results('math-aa-hl')[0]
    expect(r).toMatchObject({ id, source: 'app', sourceId: 'att-1', got: 5, max: 7, timed: true })
    expect(r.topics).toEqual([{ topicId: 'g_plane', got: 5, max: 6 }])
    const m = marks.mistakes(null)
    expect(m.map((x) => [x.pattern, x.lost, x.topicId]).sort()).toEqual([
      ['rounding', 1, 'g_plane'],
      ['time', 1, null]
    ])
    const before = ['results', 'result_topics', 'mistakes'].map(count)
    expect(marks.recordAttempt(attempt)).toBe(id)
    expect(['results', 'result_topics', 'mistakes'].map(count)).toEqual(before)
  })
})

describe('teacher-marked papers', () => {
  it('addSchoolResult stores the mark and struggled topics, refuses impossible marks', () => {
    const id = marks.addSchoolResult({
      subjectId: 'math-aa-hl',
      name: 'Unit test: vectors',
      date: '2026-11-12',
      got: 31,
      max: 40,
      struggled: ['g_line', 'g_plane'],
      note: 'Rushed the last question.'
    })
    const r = marks.results('math-aa-hl').find((x) => x.id === id)!
    expect(r).toMatchObject({
      source: 'school',
      got: 31,
      max: 40,
      improve: 'Rushed the last question.',
      topics: []
    })
    expect(marks.struggles('math-aa-hl')).toEqual([
      { topicId: 'g_line', date: '2026-11-12', resultId: id },
      { topicId: 'g_plane', date: '2026-11-12', resultId: id }
    ])
    const base = {
      subjectId: 'math-aa-hl',
      name: 'x',
      date: '2026-11-12',
      struggled: [],
      note: null
    }
    expect(() => marks.addSchoolResult({ ...base, got: 41, max: 40 })).toThrow(/out of/)
    expect(() => marks.addSchoolResult({ ...base, got: 1, max: 0 })).toThrow(/out of/)
    marks.importTracker(parseTrackerExport(trackerExport(), known))
    const tracker = marks.results('math-aa-hl').find((x) => x.source === 'tracker')!
    expect(() => marks.deleteResult(tracker.id)).toThrow(/teacher-marked/)
    marks.deleteResult(id)
    expect(marks.results('math-aa-hl').some((x) => x.source === 'school')).toBe(false)
    expect(marks.struggles('math-aa-hl')).toHaveLength(0)
  })
})

describe('topicTable', () => {
  it('combines marks, struggles and the gap', () => {
    marks.importTracker(parseTrackerExport(trackerExport(), known))
    marks.recordAttempt({
      attemptId: 'a1',
      subjectId: 'math-aa-hl',
      name: 'x',
      date: '2026-11-10',
      got: 1,
      max: 4,
      tAllowed: 10,
      tUsed: 10,
      calc: 'none',
      timed: true,
      well: null,
      parts: [{ topicId: 'g_line', awarded: 1, marks: 4, pattern: 'sign' }]
    })
    marks.addSchoolResult({
      subjectId: 'math-aa-hl',
      name: 'Unit test',
      date: '2026-11-12',
      got: 30,
      max: 40,
      struggled: ['n_cx'],
      note: null
    })
    const rows = marks.topicTable(
      'math-aa-hl',
      '2026-11-18',
      (id) => id !== 'n_seq',
      [0, 12, 23, 35, 46, 58, 69]
    )
    const byId = new Map(rows.map((r) => [r.topicId, r]))
    // g_line: tracker 2/4 then app 1/4 — 3/8 = 37.5%, below the grade-6 line, understood → gap.
    expect(byId.get('g_line')).toMatchObject({
      attempts: 2,
      grade: 4,
      trend: 'down',
      struggled: 0,
      gap: true
    })
    expect(byId.get('g_line')!.percent).toBeCloseTo(37.5)
    // n_cx: no marks, struggled on a recent teacher paper, understood → gap.
    expect(byId.get('n_cx')).toMatchObject({ percent: null, struggled: 1, gap: true })
    // n_seq: 12/16 = 75%, but not understood → no gap.
    expect(byId.get('n_seq')).toMatchObject({ grade: 7, gap: false })
  })
})
