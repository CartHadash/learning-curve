import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { CATALOG, type CatalogSubject } from '../../src/core/subjects/catalog'

let db: Db
let repo: SubjectsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new SubjectsRepo(db)
})

const now = new Date().toISOString()
const addSession = (id: string): void => {
  db.prepare(
    `INSERT INTO sessions (id, title, goal, phase, model, created_at, updated_at)
     VALUES (?, 'Planes', 'planes', 'teaching', 'sonnet', ?, ?)`
  ).run(id, now, now)
}

describe('SubjectsRepo', () => {
  it('seed copies the catalogue and is idempotent', () => {
    repo.seed(CATALOG)
    const count = repo.allTopics().length
    repo.seed(CATALOG)
    expect(repo.subjects()).toHaveLength(6)
    expect(repo.allTopics()).toHaveLength(count)
    expect(repo.topics('math-aa-hl')).toHaveLength(40)
    expect(repo.topics('math-aa-hl')[0]).toMatchObject({ id: 'n_seq', subjectId: 'math-aa-hl' })
  })

  it('a later catalogue adds new topics but never renames one he edited', () => {
    repo.seed(CATALOG)
    repo.renameTopic('n_seq', 'My sequences')
    const math = CATALOG[0]
    const later: CatalogSubject = {
      ...math,
      topics: [
        { ...math.topics[0], name: 'Sequences, renamed upstream' },
        ...math.topics.slice(1),
        { id: 'n_new', area: 'NA', code: 'X', name: 'A new topic' }
      ]
    }
    repo.seed([later, ...CATALOG.slice(1)])
    const topics = repo.topics('math-aa-hl')
    expect(topics.find((t) => t.id === 'n_seq')!.name).toBe('My sequences')
    expect(topics.find((t) => t.id === 'n_new')!.name).toBe('A new topic')
  })

  it('a subject or topic dropped from the catalogue goes, unless he uses or edited it', () => {
    const extra: CatalogSubject = {
      ...CATALOG[1],
      id: 'old-subject',
      topics: [{ id: 'old_t', area: CATALOG[1].areas[0].id, code: '', name: 'Old' }]
    }
    const math = CATALOG[0]
    const gone: CatalogSubject = {
      ...math,
      topics: [
        ...math.topics,
        { id: 'n_gone', area: 'NA', code: '', name: 'Gone' },
        { id: 'n_kept', area: 'NA', code: '', name: 'Kept' }
      ]
    }
    repo.seed([gone, ...CATALOG.slice(1), extra])
    repo.importBoundaries(
      [
        {
          subject: 'BUSINESS MANAGEMENT',
          level: 'HL',
          timezone: 2,
          component: 'OVERALL',
          max: 100,
          lower: [0, 1, 2, 3, 4, 5, 6]
        }
      ],
      2,
      'May 2026'
    )
    db.prepare(
      "UPDATE subjects SET pdf_name = 'BUSINESS MANAGEMENT' WHERE id = 'old-subject'"
    ).run()
    repo.importBoundaries(
      [
        {
          subject: 'BUSINESS MANAGEMENT',
          level: 'HL',
          timezone: 2,
          component: 'OVERALL',
          max: 100,
          lower: [0, 1, 2, 3, 4, 5, 6]
        }
      ],
      2,
      'May 2026'
    )
    addSession('s1')
    repo.setTags('s1', [{ subjectId: 'math-aa-hl', topicId: 'n_kept' }])
    repo.seed(CATALOG)
    expect(repo.subjects().map((s) => s.id)).not.toContain('old-subject')
    expect(repo.boundaries('old-subject')).toEqual([])
    const ids = repo.topics('math-aa-hl').map((t) => t.id)
    expect(ids).not.toContain('n_gone')
    expect(ids).toContain('n_kept')
  })

  it('removing a topic in use is refused and names where', () => {
    repo.seed(CATALOG)
    addSession('s1')
    db.prepare(
      `INSERT INTO session_topics (session_id, subject_id, topic_id, confirmed, by) VALUES ('s1', 'math-aa-hl', 'g_line', 1, 'him')`
    ).run()
    expect(repo.removeTopic('g_line')).toEqual({ ok: false, usedIn: ['1 lesson'] })
    expect(repo.removeTopic('g_cross')).toEqual({ ok: true })
    expect(repo.topics('math-aa-hl').some((t) => t.id === 'g_cross')).toBe(false)
    repo.seed(CATALOG)
    expect(repo.topics('math-aa-hl').some((t) => t.id === 'g_cross')).toBe(false)
  })

  it('adds his own topic to a subject', () => {
    repo.seed(CATALOG)
    const t = repo.addTopic('physics-sl', repo.topics('physics-sl')[0].area, 'Uncertainty bars')
    expect(repo.topics('physics-sl').map((x) => x.id)).toContain(t.id)
    expect(t.edited).toBe(true)
  })

  it('matchSubject and linkPapers map free-text subjects', () => {
    repo.seed(CATALOG)
    expect(repo.matchSubject('Maths AA HL')).toBe('math-aa-hl')
    expect(repo.matchSubject('Mathematics: analysis and approaches')).toBe('math-aa-hl')
    expect(repo.matchSubject('math')).toBe('math-aa-hl')
    expect(repo.matchSubject('Physics SL')).toBe('physics-sl')
    expect(repo.matchSubject('Underwater basket weaving')).toBeNull()
    db.prepare(
      `INSERT INTO papers (id, title, description, subject, paper, topics, minutes, calculator, mix, model, effort, status, created_at)
       VALUES ('p1', 'T', 'D', 'Maths AA HL', 'Paper 1', '[]', 60, 0, 'mixed', 'sonnet', 'low', 'ready', ?)`
    ).run(now)
    expect(repo.linkPapers()).toBe(1)
    const row = db.prepare("SELECT subject_id FROM papers WHERE id = 'p1'").get() as {
      subject_id: string
    }
    expect(row.subject_id).toBe('math-aa-hl')
  })

  it('adds a learning track as a subject with no topics', () => {
    repo.seed(CATALOG)
    const t = repo.addTrack('Guitar')
    expect(t.track).toBe(true)
    expect(repo.subjects().find((s) => s.id === t.id)!.name).toBe('Guitar')
    expect(repo.addTrack('guitar').id).toBe(t.id)
  })
})

describe('grade boundaries', () => {
  const row = (
    subject: string,
    level: string,
    timezone: number,
    component: string,
    base: number
  ): import('../../src/core/marks/boundaries').BoundaryRow => ({
    subject,
    level,
    timezone,
    component,
    max: 100,
    lower: [0, 10, 20, 30, 40, 50, base]
  })

  it('importBoundaries saves his subjects for his time zone, reports the missing, and keeps his edits', () => {
    repo.seed(CATALOG)
    const rows = [
      row('PHYSICS', 'SL', 1, 'OVERALL', 61),
      row('PHYSICS', 'SL', 2, 'OVERALL', 62),
      row('PHYSICS', 'SL', 2, 'PAPER TWO', 63),
      row('PHYSICS', 'HL', 2, 'OVERALL', 99),
      row('MATHEMATICS ANALYSIS AND APPROACHES', 'HL', 2, 'OVERALL', 70),
      {
        subject: 'EXTENDED ESSAY',
        level: 'core',
        timezone: 0,
        component: 'OVERALL',
        max: 34,
        lower: [0, 6, 13, 20, 26]
      }
    ]
    const r = repo.importBoundaries(rows, 2, 'May 2026')
    expect(r.saved).toEqual(expect.arrayContaining(['math-aa-hl', 'physics-sl']))
    expect(r.missing).toEqual(expect.arrayContaining(['business-hl', 'cs-sl']))
    const physics = repo.boundaries('physics-sl')
    expect(physics.map((b) => b.component).sort()).toEqual(['overall', 'paper two'])
    expect(physics.find((b) => b.component === 'overall')!.lower[6]).toBe(62)

    repo.setBoundary('physics-sl', 'overall', [0, 1, 2, 3, 4, 5, 77])
    repo.importBoundaries(rows, 2, 'May 2026')
    const again = repo.boundaries('physics-sl')
    expect(again).toHaveLength(2)
    expect(again.find((b) => b.component === 'overall')!).toMatchObject({
      source: 'edited',
      lower: [0, 1, 2, 3, 4, 5, 77]
    })
  })

  it('remembers his exam time zone from the last import', () => {
    repo.seed(CATALOG)
    expect(repo.timezone()).toBeNull()
    repo.importBoundaries([row('PHYSICS', 'SL', 2, 'OVERALL', 62)], 2, 'May 2026')
    expect(repo.timezone()).toBe(2)
  })

  it('refuses a boundary edit with the wrong number of grades or out of order', () => {
    repo.seed(CATALOG)
    repo.importBoundaries([row('PHYSICS', 'SL', 2, 'OVERALL', 62)], 2, 'May 2026')
    expect(() => repo.setBoundary('physics-sl', 'overall', [0, 1, 2])).toThrow(/7 grades/)
    expect(() => repo.setBoundary('physics-sl', 'overall', [0, 10, 5, 30, 40, 50, 60])).toThrow(
      /order/
    )
  })
})

describe('topic tags', () => {
  const addCheck = (sessionId: string, i: number, confidence: number): void => {
    db.prepare(
      `INSERT INTO checks (id, session_id, message_seq, kind, prompt, answer, verdict, created_at, answered_at)
       VALUES (?, ?, ?, 'choice', 'Q', ?, 'correct', ?, ?)`
    ).run(
      `${sessionId}-c${i}`,
      sessionId,
      i,
      JSON.stringify({ choiceIndex: 0, confidence }),
      `2026-11-1${i}T10:00:00Z`,
      `2026-11-1${i}T10:00:00Z`
    )
  }

  it('setTags replaces tags and a later suggestion never overwrites his confirmed tags', () => {
    repo.seed(CATALOG)
    addSession('s1')
    repo.suggestTags('s1', ['g_plane'])
    expect(repo.tags('s1')).toEqual([
      {
        sessionId: 's1',
        subjectId: 'math-aa-hl',
        topicId: 'g_plane',
        confirmed: false,
        by: 'claude'
      }
    ])
    repo.setTags('s1', [{ subjectId: 'math-aa-hl', topicId: 'g_line' }])
    repo.suggestTags('s1', ['g_vec'])
    expect(repo.tags('s1').map((t) => [t.topicId, t.confirmed, t.by])).toEqual([
      ['g_line', true, 'him']
    ])
    const track = repo.addTrack('Guitar')
    repo.setTags('s1', [{ subjectId: track.id, topicId: null }])
    expect(repo.tags('s1')).toEqual([
      { sessionId: 's1', subjectId: track.id, topicId: null, confirmed: true, by: 'him' }
    ])
    expect(() => repo.setTags('s1', [{ subjectId: 'math-aa-hl', topicId: 'nope' }])).toThrow(
      /topic/
    )
  })

  it("practice inherits its ideas' lesson tags, unconfirmed", () => {
    repo.seed(CATALOG)
    for (const id of ['l1', 'l2', 'p1']) addSession(id)
    repo.setTags('l1', [{ subjectId: 'math-aa-hl', topicId: 'g_plane' }])
    repo.suggestTags('l2', ['g_vec'])
    repo.inheritTags('p1', ['l1', 'l2'])
    expect(repo.tags('p1').map((t) => [t.topicId, t.confirmed, t.by])).toEqual([
      ['g_plane', false, 'claude']
    ])
  })

  it('topicUnderstood uses only the latest confirmed lesson', () => {
    repo.seed(CATALOG)
    addSession('old')
    addSession('new')
    db.prepare("UPDATE sessions SET updated_at = '2026-01-01T00:00:00Z' WHERE id = 'old'").run()
    for (const i of [1, 2, 3]) addCheck('old', i, 90)
    addCheck('new', 1, 90)
    repo.setTags('old', [{ subjectId: 'math-aa-hl', topicId: 'g_plane' }])
    expect(repo.topicUnderstood('g_plane')).toBe(true)
    repo.setTags('new', [{ subjectId: 'math-aa-hl', topicId: 'g_plane' }])
    expect(repo.topicUnderstood('g_plane')).toBe(false)
    expect(repo.topicUnderstood('g_line')).toBe(false)
  })

  it('unusual topic names get plain errors', () => {
    const r = new SubjectsRepo(db)
    r.seed(CATALOG)
    const first = r.topics('math-aa-hl')[0]
    expect(() => r.addTopic('math-aa-hl', first.area, first.name.toUpperCase())).toThrow(
      `Math AA HL already has a topic called “${first.name}”.`
    )
    expect(() => r.addTopic('math-aa-hl', first.area, 'x'.repeat(121))).toThrow(
      'Keep the topic name under 120 characters.'
    )
    const second = r.topics('math-aa-hl')[1]
    expect(() => r.renameTopic(second.id, `  ${first.name} `)).toThrow(/already has a topic called/)
    expect(() => r.renameTopic(second.id, second.name)).not.toThrow() // its own name is fine
  })

  it("knows every lesson's confirmed subject in one go", () => {
    const r = new SubjectsRepo(db)
    r.seed(CATALOG)
    for (const id of ['s1', 's2', 's3']) addSession(id)
    r.setTags('s1', [{ subjectId: 'math-aa-hl', topicId: 'g_plane' }])
    r.suggestTags('s2', ['g_line']) // suggested only, not confirmed
    expect(r.confirmedSubjects()).toEqual(new Map([['s1', 'math-aa-hl']]))
  })

  it('never seeds a removed subject back', () => {
    repo.seed(CATALOG)
    repo.setRemoved('cs-sl', true)
    repo.seed(CATALOG)
    expect(repo.list().map((s) => s.id)).not.toContain('cs-sl')
    expect(repo.list()).toHaveLength(5)
    repo.setRemoved('cs-sl', false)
    expect(repo.list()).toHaveLength(6)
  })

  it('create adds a subject at the end and keeps it through a seed', () => {
    repo.seed(CATALOG)
    repo.create({
      id: 'further-maths-a2',
      name: 'Further Maths',
      short: 'Further Maths',
      level: 'A2',
      colour: '#F472B6',
      grading: 'none',
      draft: false
    })
    repo.seed(CATALOG)
    const all = repo.list()
    expect(all[all.length - 1]).toMatchObject({
      id: 'further-maths-a2',
      grading: 'none',
      level: 'A2'
    })
    repo.update('further-maths-a2', { level: 'AS', name: 'Further Mathematics' })
    expect(repo.subject('further-maths-a2')).toMatchObject({
      level: 'AS',
      name: 'Further Mathematics'
    })
  })

  it('a created subject with aliases survives a re-seed; a retired catalogue subject goes', () => {
    repo.seed(CATALOG)
    repo.create({
      id: 'my-maths',
      name: 'My Maths',
      short: 'Maths',
      level: 'HL',
      colour: '#22D3EE',
      grading: 'none',
      draft: false
    })
    db.prepare('UPDATE subjects SET aliases = ? WHERE id = ?').run('["maths"]', 'my-maths')
    repo.seed(CATALOG.filter((s) => s.id !== 'cs-sl'))
    const ids = repo.list().map((s) => s.id)
    expect(ids).toContain('my-maths')
    expect(ids).not.toContain('cs-sl')
  })
})
