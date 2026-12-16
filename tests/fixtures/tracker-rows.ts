/**
 * Marks as an older AA HL Tracker import left them in the database (source 'tracker'), written
 * straight into the tables so tests can read older marks. Invented data.
 */
import type { Db } from '../../src/main/db/connection'

interface TrackerPaper {
  sourceId: string
  name: string
  date: string
  got: number
  max: number
  tAllowed?: number | null
  tUsed?: number | null
  calc?: string | null
  timed?: boolean | null
  well?: string | null
  improve?: string | null
  topics: Array<{ topicId: string; got: number; max: number }>
}

export interface TrackerRows {
  papers: TrackerPaper[]
  notes: Array<{
    topicId: string
    note: string | null
    may: 'strong' | 'weak' | null
    severity: number | null
    suggestion: string | null
  }>
  assessments: Array<{
    sourceId: string
    name: string
    date: string
    kind: string
    papers: Record<string, { got: number; max: number }>
    reported: string | null
    target: number | null
    note: string | null
  }>
}

export const madeUpTracker = (): TrackerRows => ({
  papers: [
    {
      sourceId: 'P1-20',
      name: 'Paper 1 (20 min)',
      date: '2026-09-01',
      got: 14,
      max: 20,
      tAllowed: 20,
      tUsed: 22,
      calc: 'none',
      timed: true,
      well: 'Clean algebra throughout.',
      improve: 'Lost the last part of the vectors question.',
      topics: [
        { topicId: 'g_line', got: 2, max: 4 },
        { topicId: 'n_seq', got: 12, max: 16 }
      ]
    },
    {
      sourceId: 'P2-30',
      name: 'Paper 2 (30 min)',
      date: '2026-09-08',
      got: 20,
      max: 30,
      calc: 'gdc',
      timed: false,
      topics: [{ topicId: 'c_der', got: 20, max: 30 }]
    }
  ],
  notes: [
    {
      topicId: 'g_line',
      note: 'Mixes up direction and position vectors.',
      may: 'weak',
      severity: 2,
      suggestion: null
    },
    {
      topicId: 'n_cx',
      note: 'Fine.',
      may: 'strong',
      severity: null,
      suggestion: 'Lost marks on the Argand question.'
    }
  ],
  assessments: [
    {
      sourceId: 'mock-1',
      name: 'Autumn mock',
      date: '2026-10',
      kind: 'done',
      papers: { p1: { got: 40, max: 80 }, p2: { got: 50, max: 80 } },
      reported: '5',
      target: null,
      note: 'Made-up mock.'
    }
  ]
})

/** Writes tracker rows for AA HL, as the old import stored them. */
export function addTrackerRows(db: Db, rows: TrackerRows = madeUpTracker()): void {
  const subject = 'math-aa-hl'
  const result = db.prepare(
    `INSERT INTO results (subject_id, source, source_id, name, date, got, max, t_allowed, t_used,
       calc, timed, well, improve, created_at)
     VALUES (?, 'tracker', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
  )
  const topic = db.prepare(
    'INSERT INTO result_topics (result_id, topic_id, got, max) VALUES (?, ?, ?, ?)'
  )
  for (const p of rows.papers) {
    const { id } = result.get(
      subject,
      p.sourceId,
      p.name,
      p.date,
      p.got,
      p.max,
      p.tAllowed ?? null,
      p.tUsed ?? null,
      p.calc ?? null,
      p.timed === undefined || p.timed === null ? null : p.timed ? 1 : 0,
      p.well ?? null,
      p.improve ?? null,
      '2026-09-10T00:00:00.000Z'
    ) as { id: number }
    for (const m of p.topics) topic.run(id, m.topicId, m.got, m.max)
  }
  const note = db.prepare(
    'INSERT INTO topic_notes (topic_id, note, may, severity, suggestion) VALUES (?, ?, ?, ?, ?)'
  )
  for (const n of rows.notes) note.run(n.topicId, n.note, n.may, n.severity, n.suggestion)
  const assessment = db.prepare(
    `INSERT INTO assessments (source_id, subject_id, name, date, kind, papers, reported, target, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  for (const a of rows.assessments)
    assessment.run(
      a.sourceId,
      subject,
      a.name,
      a.date,
      a.kind,
      JSON.stringify(a.papers),
      a.reported,
      a.target,
      a.note
    )
}
