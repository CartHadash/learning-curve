import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate, NewerDatabaseError, SCHEMA_VERSION } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { undo37 } from './undo-37'
import { undo43 } from './undo-43'
import { undo45 } from './undo-45'
import { undo46 } from './undo-46'
import { undo47 } from './undo-47'
import { undo48 } from './undo-48'
import { LibraryRepo } from '../../src/main/db/library-repo'

let repo: SessionsRepo

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
})

describe('migrations', () => {
  it('running migrate twice is a no-op', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    migrate(db)
    const row = db.prepare('SELECT schema_version AS v FROM meta').get() as { v: number }
    expect(row.v).toBe(SCHEMA_VERSION)
  })

  it('refuses a database written by a newer app', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    db.prepare('UPDATE meta SET schema_version = 99').run()
    expect(() => migrate(db)).toThrow(NewerDatabaseError)
  })
})

describe('sessions', () => {
  it('creates a session in the probing phase with no SDK session yet', () => {
    const s = repo.createSession('Shortest distance from a point to a plane', 'sonnet')
    expect(s.phase).toBe('probing')
    expect(s.sdkSessionId).toBeNull()
    expect(s.title).toBe('Shortest distance from a point to a plane')
    expect(repo.getSession(s.id)).toEqual(s)
  })

  it('lists sessions newest-updated first', async () => {
    const a = repo.createSession('A', 'sonnet')
    const b = repo.createSession('B', 'sonnet')
    await new Promise((r) => setTimeout(r, 5))
    repo.updateSession(a.id, { phase: 'teaching' })
    expect(repo.listSessions().map((s) => s.id)).toEqual([a.id, b.id])
  })

  it('round-trips probe and plan JSON', () => {
    const s = repo.createSession('Goal', 'sonnet')
    const probe = {
      goal: 'g',
      strands: [{ name: 'n', floor: 'f', ceiling: 'c', misconceptions: ['m'], buildFrom: 'b' }]
    }
    const plan = [{ id: 'n1', title: 'Dot product', dependsOn: [], status: 'current' as const }]
    repo.updateSession(s.id, { probe, plan, currentNodeId: 'n1' })
    const got = repo.getSession(s.id)!
    expect(got.probe).toEqual(probe)
    expect(got.plan).toEqual(plan)
    expect(got.currentNodeId).toBe('n1')
  })
})

describe('lesson options', () => {
  it("changing an old lesson's options doesn't make it the latest", async () => {
    const s = repo.createSession('Old lesson', 'sonnet')
    const before = repo.getSession(s.id)!.updatedAt
    await new Promise((r) => setTimeout(r, 5))
    repo.updateSession(s.id, { model: 'haiku' }, { touch: false })
    expect(repo.getSession(s.id)!.model).toBe('haiku')
    expect(repo.getSession(s.id)!.updatedAt).toBe(before)
  })

  it("stores each lesson's model and effort, high by default", () => {
    expect(repo.createSession('A', 'sonnet').effort).toBe('high')
    const s = repo.createSession('B', 'opus', 'low')
    expect(repo.getSession(s.id)).toMatchObject({ model: 'opus', effort: 'low' })
  })

  it('changes them mid-lesson', () => {
    const s = repo.createSession('A', 'sonnet')
    repo.updateSession(s.id, { model: 'haiku', effort: 'medium' })
    expect(repo.getSession(s.id)).toMatchObject({ model: 'haiku', effort: 'medium' })
  })

  it('remembers the choice for new lessons, starting from Sonnet at medium effort', () => {
    expect(repo.lessonDefaults()).toEqual({ model: 'sonnet', effort: 'medium' })
    repo.setLessonDefaults({ model: 'opus', effort: 'medium' })
    expect(repo.lessonDefaults()).toEqual({ model: 'opus', effort: 'medium' })
  })
})

describe('messages', () => {
  it('numbers messages 1, 2, 3 per session, independently across sessions', () => {
    const a = repo.createSession('A', 'sonnet')
    const b = repo.createSession('B', 'sonnet')
    expect(repo.appendMessage(a.id, 'learner', 'hi').seq).toBe(1)
    expect(repo.appendMessage(a.id, 'teacher', 'hello').seq).toBe(2)
    expect(repo.appendMessage(b.id, 'learner', 'other').seq).toBe(1)
    expect(repo.appendMessage(a.id, 'learner', 'again').seq).toBe(3)
    expect(repo.listMessages(a.id).map((m) => m.markdown)).toEqual(['hi', 'hello', 'again'])
  })
})

describe('checks', () => {
  it('pendingCheck returns the unanswered check, then null once answered', () => {
    const s = repo.createSession('A', 'sonnet')
    const msg = repo.appendMessage(s.id, 'teacher', 'Which is the normal vector?')
    const c = repo.addCheck({
      sessionId: s.id,
      messageSeq: msg.seq,
      kind: 'choice',
      prompt: 'Which is the normal vector?',
      options: ['(1,2,3)', '(2,4,6)'],
      correctIndex: 0
    })
    expect(repo.pendingCheck(s.id)?.id).toBe(c.id)
    repo.answerCheck(c.id, { choiceIndex: 0, confidence: 80, thinking: 'coefficients' }, 'correct')
    expect(repo.pendingCheck(s.id)).toBeNull()
    const answered = repo.listChecks(s.id)[0]
    expect(answered.answer).toEqual({ choiceIndex: 0, confidence: 80, thinking: 'coefficients' })
    expect(answered.verdict).toBe('correct')
    expect(answered.answeredAt).toBeTruthy()
  })

  it("stores a check's purpose and plan node, and the reading thoughts in the answer", () => {
    const s = repo.createSession('A', 'sonnet')
    const msg = repo.appendMessage(s.id, 'teacher', 'Predict first')
    const c = repo.addCheck({
      sessionId: s.id,
      messageSeq: msg.seq,
      kind: 'choice',
      purpose: 'predict',
      nodeId: 'n1',
      prompt: 'Guess',
      options: ['a', 'b'],
      correctIndex: 0
    })
    repo.answerCheck(c.id, { choiceIndex: 1, readingThinking: 'hmm' }, 'incorrect')
    const got = repo.getCheck(c.id)!
    expect(got.purpose).toBe('predict')
    expect(got.nodeId).toBe('n1')
    expect(got.answer?.readingThinking).toBe('hmm')
  })
})

describe('turn state', () => {
  it('defaults to idle and round-trips an error', () => {
    const s = repo.createSession('A', 'sonnet')
    expect(repo.getTurnState(s.id)).toEqual({
      sessionId: s.id,
      status: 'idle',
      pendingCheckId: null
    })
    repo.setTurnState({
      sessionId: s.id,
      status: 'error',
      error: 'Signed out',
      pendingCheckId: null
    })
    expect(repo.getTurnState(s.id)).toEqual({
      sessionId: s.id,
      status: 'error',
      error: 'Signed out',
      pendingCheckId: null
    })
  })
})

describe('side threads', () => {
  it('stores threads and exchanges, and lists finished undelivered ones until marked delivered', () => {
    const s = repo.createSession('A', 'sonnet')
    const t = repo.createSideThread(s.id, 3, 'the drop runs along the normal')
    const e1 = repo.addExchange(t.id, 'Why the normal?')
    const e2 = repo.addExchange(t.id, 'Still pending')
    repo.updateExchange(e1.id, { answer: 'Because…', status: 'done' })

    const threads = repo.listSideThreads(s.id)
    expect(threads).toHaveLength(1)
    expect(threads[0].quote).toBe('the drop runs along the normal')
    expect(threads[0].exchanges.map((e) => [e.question, e.status])).toEqual([
      ['Why the normal?', 'done'],
      ['Still pending', 'pending']
    ])

    expect(repo.undeliveredExchanges(s.id).map((e) => e.id)).toEqual([e1.id])
    repo.markExchangesDelivered([e1.id])
    expect(repo.undeliveredExchanges(s.id)).toEqual([])
    expect(e2.seq).toBe(2)
  })
})

describe('demos', () => {
  it('stores a demo, updates it, and a rollback past its block removes it', () => {
    const s = repo.createSession('A', 'sonnet')
    const m = repo.appendMessage(s.id, 'teacher', 'Try it:')
    const d = repo.addDemo({ sessionId: s.id, messageSeq: m.seq, title: 'GD', brief: 'slider' })
    expect(repo.getDemo(d.id)?.status).toBe('pending')
    repo.updateDemo(d.id, { status: 'done', html: '<html></html>' })
    expect(repo.listDemos(s.id)[0]).toMatchObject({ title: 'GD', status: 'done' })
    expect(repo.getDemoHtml(d.id)).toBe('<html></html>')
    expect(repo.listDemos(s.id)[0]).not.toHaveProperty('html')

    repo.rollbackTo(s.id, {
      seq: 0,
      phase: 'teaching',
      probe: null,
      plan: null,
      currentNodeId: null
    })
    expect(repo.listDemos(s.id)).toEqual([])
  })

  it('keeps the skill and facts a visual was asked for with, when it has them', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const r = new SessionsRepo(db)
    const s = r.createSession('A', 'sonnet')
    const base = { sessionId: s.id, messageSeq: 1, title: 'T', brief: 'b' }
    const d = r.addDemo({ ...base, skill: 'programming', facts: ['a[1:3] has 2 items'] })
    expect(r.getDemo(d.id)).toEqual(d)
    expect(d).toMatchObject({ skill: 'programming', facts: ['a[1:3] has 2 items'] })
    const plain = r.getDemo(r.addDemo(base).id)!
    expect(plain.skill).toBeUndefined()
    expect(plain.facts).toBeUndefined()
    db.prepare("UPDATE demos SET facts = 'not json', skill = 'gone' WHERE id = ?").run(d.id)
    expect(r.getDemo(d.id)!.facts).toBeUndefined()
    expect(r.getDemo(d.id)!.skill).toBeUndefined()
  })

  it('marks demos still building at launch as interrupted', () => {
    const s = repo.createSession('A', 'sonnet')
    const d = repo.addDemo({ sessionId: s.id, messageSeq: 1, title: 'GD', brief: 'b' })
    repo.failPendingDemos()
    expect(repo.getDemo(d.id)).toMatchObject({ status: 'error' })
  })

  it('a visual for a plan step waits to be shown, and outlives the app closing until then', () => {
    const s = repo.createSession('A', 'sonnet')
    const add = (): string =>
      repo.addDemo({ sessionId: s.id, messageSeq: 1, nodeId: 'n1', title: 'T', brief: 'b' }).id
    const waiting = add()
    const shown = add()
    repo.showDemo(shown, 4)
    expect(repo.getDemo(waiting)).toMatchObject({ nodeId: 'n1', shownSeq: null })
    expect(repo.getDemo(shown)).toMatchObject({ nodeId: 'n1', shownSeq: 4 })
    repo.failPendingDemos()
    expect(repo.getDemo(waiting)!.status).toBe('pending')
    expect(repo.getDemo(shown)!.status).toBe('error')
  })

  it('a visual without a step is shown where it was asked for', () => {
    const s = repo.createSession('A', 'sonnet')
    const d = repo.addDemo({ sessionId: s.id, messageSeq: 3, title: 'T', brief: 'b' })
    expect(d.shownSeq).toBe(3)
    expect(repo.getDemo(d.id)!.shownSeq).toBe(3)
    expect(repo.getDemo(d.id)!.nodeId).toBeUndefined()
  })

  it('a rollback takes back where a visual was shown, but keeps the visual', () => {
    const s = repo.createSession('A', 'sonnet')
    const add = (): string =>
      repo.addDemo({ sessionId: s.id, messageSeq: 1, nodeId: 'n1', title: 'T', brief: 'b' }).id
    const [before, after] = [add(), add()]
    repo.showDemo(before, 2)
    repo.showDemo(after, 3)
    repo.rollbackTo(s.id, {
      seq: 2,
      phase: 'teaching',
      probe: null,
      plan: null,
      currentNodeId: null
    })
    expect(repo.getDemo(before)!.shownSeq).toBe(2)
    expect(repo.getDemo(after)!.shownSeq).toBeNull()
  })
})

describe('migration 21: code checks', () => {
  it('keeps an existing check and stores a code check with its language and starter', () => {
    const s = repo.createSession('Numpy', 'sonnet')
    const old = repo.addCheck({ sessionId: s.id, messageSeq: 1, kind: 'math', prompt: 'Old one' })
    const c = repo.addCheck({
      sessionId: s.id,
      messageSeq: 2,
      kind: 'code',
      prompt: 'Write it.',
      code: { language: 'python', starter: 'import numpy as np' }
    })
    expect(repo.getCheck(old.id)).toMatchObject({ kind: 'math', prompt: 'Old one' })
    expect(repo.getCheck(old.id)!.code).toBeUndefined()
    expect(repo.getCheck(c.id)!.code).toEqual({ language: 'python', starter: 'import numpy as np' })
  })
})

const VISUAL_COLUMNS = ['skill', 'facts', 'answers', 'node_id', 'shown_seq']

/** Undoes version 36 (lesson seconds) and 34 (visual skills); 35 re-runs harmlessly. */
function undo34(db: ReturnType<typeof openDatabase>): void {
  undo37(db)
  db.exec('ALTER TABLE sessions DROP COLUMN study_seconds')
  for (const c of VISUAL_COLUMNS) db.exec(`ALTER TABLE demos DROP COLUMN ${c}`)
}

/** Undoes versions 34 and 33 (flashcard cues). */
function undo33(db: ReturnType<typeof openDatabase>): void {
  undo34(db)
  db.exec('DROP TRIGGER propositions_cue_stale')
  db.exec('ALTER TABLE propositions DROP COLUMN cue')
  db.exec('ALTER TABLE propositions DROP COLUMN cue_tried_at')
}

/** Takes a migrated database back to before version 23 (the knowledge graph as concepts). */
/** Undoes versions 27 (personas), 26 and 25 (names), 24 (archived chats) and then 23, for tests that rebuild an older database. */
function undo23(db: ReturnType<typeof openDatabase>): void {
  undo33(db)
  db.exec('ALTER TABLE sessions DROP COLUMN persona')
  db.exec('DROP TABLE profile')
  db.exec('DROP TABLE usage_calls')
  db.exec('DROP TABLE usage_events')
  db.exec('DROP TABLE usage_counters')
  db.exec('ALTER TABLE turn_state DROP COLUMN error_code')
  db.exec('ALTER TABLE subjects DROP COLUMN custom')
  db.exec('ALTER TABLE subjects DROP COLUMN removed')
  db.exec('ALTER TABLE propositions DROP COLUMN name_tried_at')
  db.exec('ALTER TABLE propositions DROP COLUMN name')
  db.exec('ALTER TABLE sessions DROP COLUMN archived_at')
  for (const col of ['example', 'area_id', 'tag'])
    db.exec(`ALTER TABLE propositions DROP COLUMN ${col}`)
  db.exec('DROP TABLE next_ideas')
  db.exec('DROP TABLE areas')
}

describe('version 25: idea names', () => {
  it('adds a name column to ideas and next ideas', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    for (const table of ['propositions', 'next_ideas']) {
      const cols = (
        db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{
          name: string
        }>
      ).map((c) => c.name)
      expect(cols).toContain('name')
    }
  })
})

describe('version 26: naming offered once per idea', () => {
  it('adds name_tried_at to ideas and next ideas', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    for (const table of ['propositions', 'next_ideas']) {
      const cols = (
        db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{
          name: string
        }>
      ).map((c) => c.name)
      expect(cols).toContain('name_tried_at')
    }
  })
})

describe('version 27: lessons remember their persona (tutor personas 2026-12-03)', () => {
  it('leaves the default unset when his last choice was Guided', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo33(db)
    db.exec('ALTER TABLE sessions DROP COLUMN persona')
    db.exec('DROP TABLE profile')
    db.exec('DROP TABLE usage_calls')
    db.exec('DROP TABLE usage_events')
    db.exec('DROP TABLE usage_counters')
    db.exec('ALTER TABLE turn_state DROP COLUMN error_code')
    db.exec('ALTER TABLE subjects DROP COLUMN custom')
    db.exec('ALTER TABLE subjects DROP COLUMN removed')
    db.prepare('UPDATE meta SET schema_version = 26').run()
    db.prepare("INSERT INTO settings (key, value) VALUES ('lesson_defaults', ?)").run(
      JSON.stringify({ model: 'opus', effort: 'low' })
    )
    migrate(db)
    expect(
      db.prepare("SELECT value FROM settings WHERE key = 'persona_default'").get()
    ).toBeUndefined()
  })

  it('adds sessions.persona; a Socratic lesson becomes the Socratic persona, the rest none', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo33(db)
    db.exec('ALTER TABLE sessions DROP COLUMN persona')
    db.exec('DROP TABLE profile')
    db.exec('DROP TABLE usage_calls')
    db.exec('DROP TABLE usage_events')
    db.exec('DROP TABLE usage_counters')
    db.exec('ALTER TABLE turn_state DROP COLUMN error_code')
    db.exec('ALTER TABLE subjects DROP COLUMN custom')
    db.exec('ALTER TABLE subjects DROP COLUMN removed')
    db.prepare('UPDATE meta SET schema_version = 26').run()
    const insert = db.prepare(
      `INSERT INTO sessions (id, title, goal, phase, model, effort, kind, targets, review, style, created_at, updated_at)
       VALUES (?, 'Limits', 'Limits', 'teaching', 'sonnet', 'high', 'lesson', '[]', 0, ?, '2026-12-01', '2026-12-01')`
    )
    insert.run('soc', 'socratic')
    insert.run('old', null)
    db.prepare("INSERT INTO settings (key, value) VALUES ('lesson_defaults', ?)").run(
      JSON.stringify({ model: 'sonnet', effort: 'high', style: 'socratic', mode: 'teach' })
    )
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.getSession('soc')!.persona).toBe('socratic')
    // Every other old lesson keeps teaching as it did: Guided, whatever his default becomes.
    expect(repo.getSession('old')!.persona).toBe('guided')
    // His last start-screen choice carries over as his default persona.
    expect(db.prepare("SELECT value FROM settings WHERE key = 'persona_default'").get()).toEqual({
      value: 'socratic'
    })
    expect(repo.getSession('soc')!.updatedAt).toBe('2026-12-01')
  })
})

describe('upgrading his database to version 23', () => {
  it('keeps every idea, with no area, tag or example yet', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo23(db)
    db.prepare('UPDATE meta SET schema_version = 22').run()
    const t = new Date().toISOString()
    db.prepare(
      "INSERT INTO propositions (text, norm, created_at, updated_at) VALUES ('Views share memory', 'views share memory', ?, ?)"
    ).run(t, t)
    migrate(db)
    const row = db.prepare('SELECT text, example, area_id, tag FROM propositions').get()
    expect(row).toEqual({ text: 'Views share memory', example: null, area_id: null, tag: null })
    expect(db.prepare('SELECT COUNT(*) AS n FROM areas').get()).toEqual({ n: 0 })
  })
})

describe('upgrading his database to version 21', () => {
  it('a version-20 database with a lesson in progress keeps every message, check and answer', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    db.exec('ALTER TABLE checks DROP COLUMN code_spec')
    db.exec('ALTER TABLE practice_problems DROP COLUMN code_spec')
    // Undo version 22 too, so this really is a version-20 database.
    for (const col of [
      'short_title',
      'style',
      'notes',
      'notes_seq',
      'context_tokens',
      'context_window'
    ])
      db.exec(`ALTER TABLE sessions DROP COLUMN ${col}`)
    db.exec('DROP TABLE lesson_sheets')
    undo23(db)
    db.prepare('UPDATE meta SET schema_version = 20').run()
    const old = new SessionsRepo(db)
    // Written the way the version-20 app wrote it (no style column then).
    db.prepare(
      `INSERT INTO sessions (id, title, goal, phase, model, effort, kind, targets, review, created_at, updated_at)
       VALUES ('s1', 'Numpy and pandas', 'Numpy and pandas', 'teaching', 'sonnet', 'high', 'lesson', '[]', 0, '2026-12-01', '2026-12-01')`
    ).run()
    const s = { id: 's1' }
    old.appendMessage(s.id, 'teacher', 'What does axis=0 do?')
    // Written the way the version-20 app wrote it (it had no code_spec column).
    db.prepare(
      `INSERT INTO checks (id, session_id, message_seq, kind, prompt, answer, created_at, answered_at)
       VALUES ('c1', ?, 1, 'math', 'a + b?', ?, '2026-12-01', '2026-12-01')`
    ).run(s.id, JSON.stringify({ latex: '[4, 20]', confidence: 60 }))
    const c = { id: 'c1' }
    migrate(db)
    const now = new SessionsRepo(db)
    expect(now.getSession(s.id)!.title).toBe('Numpy and pandas')
    expect(now.listMessages(s.id).map((m) => m.markdown)).toEqual(['What does axis=0 do?'])
    expect(now.getCheck(c.id)).toMatchObject({
      kind: 'math',
      answer: { latex: '[4, 20]', confidence: 60 }
    })
  })
})

describe('version 22: short names, style, notes and context', () => {
  it('adds the lesson columns and the summary sheets table, and keeps a version-21 lesson', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const repo = new SessionsRepo(db)
    const s = repo.createSession('Numpy and pandas', 'sonnet')
    expect(repo.getSession(s.id)).toMatchObject({
      title: 'Numpy and pandas',
      shortTitle: null,
      notes: null,
      notesSeq: null,
      contextTokens: null
    })
    repo.updateSession(s.id, {
      shortTitle: 'NumPy basics',
      notes: 'He knows axis=0.',
      notesSeq: 4,
      contextTokens: 61234,
      contextWindow: 200000
    })
    expect(repo.getSession(s.id)).toMatchObject({
      shortTitle: 'NumPy basics',
      notes: 'He knows axis=0.',
      notesSeq: 4,
      contextTokens: 61234,
      contextWindow: 200000
    })
    const cols = (
      db.prepare("SELECT name FROM pragma_table_info('lesson_sheets')").all() as Array<{
        name: string
      }>
    ).map((r) => r.name)
    expect(cols).toEqual(['session_id', 'markdown', 'created_at'])
  })
})

describe('plan usage setting', () => {
  it('keeps the last plan usage the SDK reported, for each limit', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.planUsage()).toBeNull()
    const five = { status: 'allowed' as const, window: 'five_hour', percent: 42 }
    const week = { status: 'allowed' as const, window: 'seven_day', percent: 10 }
    repo.setPlanUsage({ windows: { five_hour: five, seven_day: week }, last: 'seven_day' })
    expect(repo.planUsage()).toEqual({
      windows: { five_hour: five, seven_day: week },
      last: 'seven_day'
    })
  })

  it('reads the single figure older versions stored', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const old = { status: 'allowed', window: 'seven_day', percent: 42 }
    db.prepare("INSERT INTO settings (key, value) VALUES ('plan.usage', ?)").run(
      JSON.stringify(old)
    )
    expect(new SessionsRepo(db).planUsage()).toEqual({
      windows: { seven_day: old },
      last: 'seven_day'
    })
  })
})

describe('migration 32: start-screen topics', () => {
  const OLD_TWELVE = [
    'maths',
    'physics',
    'chemistry',
    'biology',
    'history',
    'languages',
    'computing',
    'economics',
    'geography',
    'art',
    'music',
    'philosophy'
  ]
  /** A database at version 31 with this saved topic value, then migrated. */
  const after = (value: string): string | null => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo33(db)
    db.prepare('UPDATE meta SET schema_version = 31').run()
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('home_notes_topics', ?)").run(
      value
    )
    migrate(db)
    const row = db.prepare("SELECT value FROM settings WHERE key = 'home_notes_topics'").get() as
      { value: string } | undefined
    return row?.value ?? null
  }

  it('turns a list of all twelve earlier topics into "every topic"', () => {
    expect(after(JSON.stringify(OLD_TWELVE))).toBeNull()
  })

  it('keeps a list he narrowed', () => {
    expect(after(JSON.stringify(['maths', 'art']))).toBe('["maths","art"]')
  })

  it('leaves a value that is not JSON alone instead of failing to start', () => {
    expect(after('not json')).toBe('not json')
  })
})

describe('version 33: flashcard cues', () => {
  const cols = (db: ReturnType<typeof openDatabase>): string[] =>
    (
      db.prepare("SELECT name FROM pragma_table_info('propositions')").all() as Array<{
        name: string
      }>
    ).map((c) => c.name)
  const insert = (db: ReturnType<typeof openDatabase>, text: string): number =>
    Number(
      db
        .prepare(
          "INSERT INTO propositions (text, norm, created_at, updated_at) VALUES (?, ?, 't', 't')"
        )
        .run(text, text.toLowerCase()).lastInsertRowid
    )
  const row = (db: ReturnType<typeof openDatabase>, id: number): Record<string, unknown> =>
    db.prepare('SELECT * FROM propositions WHERE id = ?').get(id) as Record<string, unknown>

  it('adds cue and cue_tried_at to ideas', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    expect(cols(db)).toEqual(expect.arrayContaining(['cue', 'cue_tried_at']))
  })

  it('a version-32 database keeps every idea, with no cue yet', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo33(db)
    db.prepare('UPDATE meta SET schema_version = 32').run()
    const id = insert(db, 'Water boils at 100 C')
    migrate(db)
    expect(row(db, id).text).toBe('Water boils at 100 C')
    expect(row(db, id).cue).toBeNull()
  })

  it("changing an idea's text clears its cue and its offer", () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const id = insert(db, 'Old wording')
    db.prepare("UPDATE propositions SET cue = 'Q?', cue_tried_at = 'x' WHERE id = ?").run(id)
    db.prepare("UPDATE propositions SET text = 'New wording' WHERE id = ?").run(id)
    expect(row(db, id).cue).toBeNull()
    expect(row(db, id).cue_tried_at).toBeNull()
  })

  it('changing only its name or example keeps the cue', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const id = insert(db, 'Same wording')
    db.prepare("UPDATE propositions SET cue = 'Q?', cue_tried_at = 'x' WHERE id = ?").run(id)
    db.prepare("UPDATE propositions SET name = 'N', example = 'E' WHERE id = ?").run(id)
    expect(row(db, id).cue).toBe('Q?')
    expect(row(db, id).cue_tried_at).toBe('x')
  })

  it('saving the same text again keeps the cue', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const id = insert(db, 'Same wording')
    db.prepare("UPDATE propositions SET cue = 'Q?' WHERE id = ?").run(id)
    db.prepare("UPDATE propositions SET text = 'Same wording' WHERE id = ?").run(id)
    expect(row(db, id).cue).toBe('Q?')
  })
})

describe('version 34: visual skills', () => {
  it('a version-33 database keeps its demos, with the new columns empty', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo34(db)
    db.prepare('UPDATE meta SET schema_version = 33').run()
    const s = { id: 's' }
    db.prepare(
      "INSERT INTO sessions (id, title, goal, phase, model, created_at, updated_at) VALUES ('s', 'A', 'A', 'probing', 'sonnet', 't', 't')"
    ).run()
    // Written the way the version-33 app wrote it.
    db.prepare(
      "INSERT INTO demos (id, session_id, message_seq, title, brief, html, status, created_at) VALUES ('d', ?, 2, 'GD', 'b', '<p>old</p>', 'done', 't')"
    ).run(s.id)
    migrate(db)
    const row = db.prepare("SELECT * FROM demos WHERE id = 'd'").get() as Record<string, unknown>
    expect(row).toMatchObject({ title: 'GD', html: '<p>old</p>', status: 'done', message_seq: 2 })
    for (const c of VISUAL_COLUMNS) expect(row[c]).toBeNull()
  })
})

describe('version 43: sittings', () => {
  it('a version-42 lesson reads as not started from his words, with no style tip', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo43(db)
    db.prepare('UPDATE meta SET schema_version = 42').run()
    db.prepare(
      "INSERT INTO sessions (id, title, goal, phase, model, created_at, updated_at) VALUES ('s', 'A', 'A', 'planning', 'sonnet', 't', 't')"
    ).run()
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.getSession('s')).toMatchObject({ ownStart: false, styleTip: null })
    const own = repo.createSession('B', 'sonnet', 'high', 'lesson', [], { ownStart: true })
    expect(repo.getSession(own.id)!.ownStart).toBe(true)
    repo.updateSession(own.id, { styleTip: { voice: 'exam-coach', reason: 'r' } })
    expect(repo.getSession(own.id)!.styleTip).toEqual({ voice: 'exam-coach', reason: 'r' })
  })
})

describe('version 45: picture slides', () => {
  it('a version-44 library keeps its pages, with no page read from its picture yet', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo45(db)
    db.prepare('UPDATE meta SET schema_version = 44').run()
    const before = new LibraryRepo(db)
    const id = before.upsertFile('', { path: '/made/Deck.pdf', size: 1, mtimeMs: 1 })
    before.addPages(id, [{ page: 1, text: 'A made-up title' }])
    migrate(db)
    const repo = new LibraryRepo(db)
    expect(repo.readPages(id, [1])[0].text).toBe('A made-up title')
    expect(repo.pageReads(id).size).toBe(0)
    repo.savePageRead(id, 1, 'A made-up title\n$x^2$', 'vision')
    expect(repo.pageReads(id).get(1)).toBe('vision')
    repo.clearPages(id)
    expect(repo.pageReads(id).size).toBe(0)
  })
})

describe('version 46: where a lesson conversation started', () => {
  it('a version-45 lesson keeps its context count, with no start known until its next conversation', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo46(db)
    db.prepare('UPDATE meta SET schema_version = 45').run()
    const before = new SessionsRepo(db)
    const s = before.createSession('Made-up goal', 'sonnet')
    before.updateSession(s.id, { contextTokens: 40_000 })
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.getSession(s.id)).toMatchObject({ contextTokens: 40_000, contextBase: null })
    repo.updateSession(s.id, { contextBase: 17_000 })
    expect(repo.getSession(s.id)!.contextBase).toBe(17_000)
  })

  it('a version-46 lesson gets no code language, and keeps one its plan names', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo47(db)
    db.prepare('UPDATE meta SET schema_version = 46').run()
    const before = new SessionsRepo(db)
    const s = before.createSession('Made-up goal', 'sonnet')
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.getSession(s.id)!.codeLanguage).toBeNull()
    repo.updateSession(s.id, { codeLanguage: 'rust' })
    expect(repo.getSession(s.id)!.codeLanguage).toBe('rust')
  })

  it('a version-47 check has no re-mark, and keeps one the tutor makes', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    undo48(db)
    db.prepare('UPDATE meta SET schema_version = 47').run()
    const before = new SessionsRepo(db)
    const s = before.createSession('Made-up goal', 'sonnet')
    const c = before.addCheck({ sessionId: s.id, messageSeq: 1, kind: 'choice', prompt: 'p' })
    before.answerCheck(c.id, { choiceIndex: 0 }, 'incorrect')
    migrate(db)
    const repo = new SessionsRepo(db)
    expect(repo.getCheck(c.id)!.regrade).toBeUndefined()
    repo.regradeCheck(c.id, 'correct', 'Right after all.')
    expect(repo.getCheck(c.id)).toMatchObject({
      verdict: 'correct',
      regrade: { from: 'incorrect', reason: 'Right after all.' }
    })
  })
})
