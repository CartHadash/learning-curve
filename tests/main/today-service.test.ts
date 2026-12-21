import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { MarksRepo } from '../../src/main/db/marks-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { CATALOG } from '../../src/core/subjects/catalog'
import { TodayService } from '../../src/main/today/today-service'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { addTrackerRows } from '../fixtures/tracker-rows'
import { emptyProfile, type StoredProfile } from '../../src/core/profile/profile'

let db: Db
let today: TodayService
let settings: Map<string, string>
let subjects: SubjectsRepo
let marks: MarksRepo
let sessions: SessionsRepo
let url: string | null
let stored: StoredProfile | null

const FEED = (title: string, date: string): string =>
  [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    `UID:${title}`,
    `SUMMARY:${title}`,
    `DTSTART;VALUE=DATE:${date}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  subjects = new SubjectsRepo(db)
  subjects.seed(CATALOG)
  subjects.setBoundary('math-aa-hl', 'overall', [0, 10, 20, 34, 48, 61, 74])
  marks = new MarksRepo(db)
  sessions = new SessionsRepo(db)
  settings = new Map()
  url = null
  stored = { origin: 'existing', profile: emptyProfile(), updatedAt: '' }
  today = new TodayService({
    subjects,
    marks,
    sessions,
    settings: {
      get: (k) => settings.get(k) ?? null,
      set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
    },
    toddleUrl: () => url,
    deadlines: new DeadlinesRepo(db),
    profile: () => stored
  })
})

describe('TodayService', () => {
  it('gathers deadlines, gaps, weak topics, tracks, mistakes and the countdown', async () => {
    // A gap: understood (a tagged lesson ending with 3 confident right answers) but 50% in papers.
    const s = sessions.createSession('Lines', 'sonnet')
    subjects.setTags(s.id, [{ subjectId: 'math-aa-hl', topicId: 'g_line' }])
    for (const i of [1, 2, 3])
      db.prepare(
        `INSERT INTO checks (id, session_id, message_seq, kind, prompt, answer, verdict, created_at, answered_at) VALUES (?, ?, ?, 'choice', 'Q', ?, 'correct', ?, ?)`
      ).run(
        `c${i}`,
        s.id,
        i,
        JSON.stringify({ choiceIndex: 0, confidence: 90 }),
        `2026-11-1${i}`,
        `2026-11-1${i}`
      )
    marks.recordAttempt({
      attemptId: 'a',
      subjectId: 'math-aa-hl',
      name: 'P',
      date: '2026-11-10',
      got: 5,
      max: 14,
      tAllowed: 30,
      tUsed: 30,
      calc: 'none',
      timed: true,
      well: null,
      parts: [
        { topicId: 'g_line', awarded: 3, marks: 6, pattern: 'rounding' },
        { topicId: 'c_der', awarded: 2, marks: 8, pattern: 'rounding' }
      ]
    })
    // A track used recently.
    const t = sessions.createSession('Guitar scales', 'sonnet')
    const track = subjects.addTrack('Guitar')
    subjects.setTags(t.id, [{ subjectId: track.id, topicId: null }])
    url = 'https://example.invalid/cal.ics'
    await today.refreshToddle(async () => FEED('Business IA draft', '20261120'))
    const r = today.get('2026-11-19')
    // An install from before the setup (no exam date ever asked): the May 2027 session.
    expect(r.daysLeft).toBe(163)
    expect('budget' in r).toBe(false)
    expect(r.deadlines.map((d) => [d.title, d.subject?.name ?? null])).toEqual([
      ['Business IA draft', 'Business management HL']
    ])
    expect(r.plan.map((p) => [p.kind, p.title])).toEqual([
      ['deadline', 'Business IA draft'],
      ['gap', 'Lines in 3D'],
      ['weak', 'Derivative rules, tangents, optimisation']
    ])
    expect('later' in r).toBe(false)
    expect(r.mistakes).toEqual([{ pattern: 'rounding', label: 'Early rounding', count: 2 }])
    expect(r.toddle).toMatchObject({ connected: true, error: null })
  })

  it('a failed Toddle fetch keeps the cached deadlines and says what went wrong', async () => {
    url = 'https://example.invalid/secret-feed.ics'
    await today.refreshToddle(async () => FEED('Essay', '20261121'))
    await today.refreshToddle(async () => {
      throw new Error('fetch failed for https://example.invalid/secret-feed.ics')
    })
    const r = today.get('2026-11-19')
    expect(r.deadlines.map((d) => d.title)).toEqual(['Essay'])
    expect(r.toddle.error).toMatch(/Couldn’t reach Toddle/)
    expect(r.toddle.error).not.toContain('secret-feed')
    await today.refreshToddle(async () => '<html>Please sign in</html>')
    expect(today.get('2026-11-19').toddle.error).toMatch(/calendar/)
  })

  it('the exam date can be changed, within reason', () => {
    today.set({ examDate: '2027-05-04' })
    expect(today.get('2026-11-19')).toMatchObject({ examDate: '2027-05-04', daysLeft: 166 })
    expect(() => today.set({ examDate: 'soon' })).toThrow(/date/)
  })

  it('ignores a minutes budget saved by an older version, and never suggests a holiday', async () => {
    settings.set('today_budget', '15')
    url = 'https://example.invalid/cal.ics'
    await today.refreshToddle(async () => FEED('Winter break', '20261120'))
    const r = today.get('2026-11-19')
    expect(r.deadlines).toEqual([])
    expect(r.plan.some((p) => p.title === 'Winter break')).toBe(false)
  })
})

describe('TodayService: Toddle and weak topics', () => {
  it('a fetch still running when he disconnects writes nothing back', async () => {
    url = 'https://example.invalid/a.ics'
    let release: (t: string) => void = () => undefined
    const pending = today.refreshToddle(() => new Promise((r) => (release = r)))
    url = null
    today.forgetToddle()
    release(FEED('Old', '20261121'))
    await pending
    expect(settings.get('toddle_events')).toBeUndefined()
    expect(today.get('2026-11-19').deadlines).toEqual([])
  })

  it("a network failure says it couldn't reach Toddle and when the deadlines are from", async () => {
    url = 'https://example.invalid/a.ics'
    await today.refreshToddle(async () => FEED('Essay', '20261121'))
    await today.refreshToddle(async () => {
      throw new TypeError('fetch failed')
    })
    expect(today.get('2026-11-19').toddle.error).toMatch(
      /Couldn’t reach Toddle.*showing the deadlines from/
    )
  })

  it('a topic flagged weak in his notes is recommended even when it scores above the grade-5 line', () => {
    addTrackerRows(db, {
      papers: [
        {
          sourceId: 'P',
          name: 'P',
          date: '2026-11-01',
          got: 7,
          max: 10,
          topics: [{ topicId: 'n_seq', got: 7, max: 10 }]
        }
      ],
      notes: [{ topicId: 'n_seq', note: null, may: 'weak', severity: 2, suggestion: null }],
      assessments: []
    })
    const r = today.get('2026-11-19')
    expect(r.plan.some((x) => x.kind === 'weak' && x.title.startsWith('Sequences'))).toBe(true)
  })

  describe('his own deadlines', () => {
    const DAY = '2026-12-01'

    it('refuses an empty title, a past day and a very long title', () => {
      expect(() =>
        today.addDeadline({ title: '  ', due: '2026-12-03', subjectId: null }, DAY)
      ).toThrow("Say what's due.")
      expect(() =>
        today.addDeadline({ title: 'Essay', due: '2026-11-30', subjectId: null }, DAY)
      ).toThrow('Choose today or a later day.')
      expect(() =>
        today.addDeadline({ title: 'x'.repeat(201), due: '2026-12-03', subjectId: null }, DAY)
      ).toThrow()
    })

    it('lists his deadline with its subject, next to Toddle ones, without holidays', async () => {
      url = 'https://example.test/cal.ics'
      await today.refreshToddle(async () =>
        [FEED('Physics lab report', '20261204'), FEED('Puente (Bank Holiday)', '20261207')]
          .join('\r\n')
          .replace(/END:VCALENDAR\r\nBEGIN:VCALENDAR\r\n/g, '')
      )
      today.addDeadline({ title: 'IA draft', due: DAY, subjectId: 'math-aa-hl' }, DAY)
      const rows = today.deadlines(DAY)
      expect(rows.map((r) => r.title)).toEqual(['IA draft', 'Physics lab report'])
      expect(rows[0].subject).toMatchObject({ id: 'math-aa-hl', colour: expect.any(String) })
      expect(rows[0].subject?.name).toMatch(/Math/)
    })

    it('shows no subject on a deadline once its subject is removed, and again once it is back', async () => {
      url = 'https://example.test/cal.ics'
      await today.refreshToddle(async () => FEED('Physics lab report', '20261204'))
      today.addDeadline({ title: 'IA draft', due: DAY, subjectId: 'math-aa-hl' }, DAY)
      const physics = today.deadlines(DAY).find((r) => r.title === 'Physics lab report')?.subject
      expect(physics).not.toBeNull()
      const subjectOf = (title: string): string | null =>
        today.deadlines(DAY).find((r) => r.title === title)?.subject?.id ?? null
      subjects.setRemoved('math-aa-hl', true)
      subjects.setRemoved(physics!.id, true)
      // His own deadline and the Toddle one guessed from its title both lose the name and colour.
      expect(subjectOf('IA draft')).toBeNull()
      expect(subjectOf('Physics lab report')).toBeNull()
      // A removed subject can't be chosen for a deadline either.
      const key = today.deadlines(DAY).find((r) => r.title === 'IA draft')!.key
      expect(() => today.setDeadlineSubject(key, 'math-aa-hl')).toThrow()
      // The link is kept, so adding the subject back brings it back.
      subjects.setRemoved('math-aa-hl', false)
      expect(subjectOf('IA draft')).toBe('math-aa-hl')
    })

    it('hides a Toddle deadline he says is not one, even if the stored list is broken', async () => {
      url = 'https://example.test/cal.ics'
      await today.refreshToddle(async () => FEED('Assembly', '20261203'))
      settings.set('deadline_hidden', '{broken')
      expect(today.deadlines('2026-12-01').map((r) => r.title)).toEqual(['Assembly'])
      today.hideToddle('Assembly')
      expect(today.deadlines('2026-12-01')).toEqual([])
      today.unhideToddle('Assembly')
      expect(today.deadlines('2026-12-01').map((r) => r.title)).toEqual(['Assembly'])
    })

    it('sets the subject of any deadline in the list, Toddle ones too (his ask 2026-12-07)', async () => {
      url = 'https://example.test/cal.ics'
      // "Physics" in the title makes the guess; "IA draft" has no subject word at all.
      await today.refreshToddle(async () =>
        [FEED('Physics lab report', '20261204'), FEED('IA draft', '20261205')]
          .join('\r\n')
          .replace(/END:VCALENDAR\r\nBEGIN:VCALENDAR\r\n/g, '')
      )
      today.addDeadline({ title: 'Essay', due: '2026-12-03', subjectId: null }, DAY)
      const subjectOf = (title: string): string | null =>
        today.deadlines(DAY).find((r) => r.title === title)?.subject?.id ?? null
      expect(subjectOf('IA draft')).toBeNull()
      const physics = subjectOf('Physics lab report')
      expect(physics).not.toBeNull()

      today.setDeadlineSubject('toddle:IA draft', 'math-aa-hl')
      expect(subjectOf('IA draft')).toBe('math-aa-hl')
      // His choice wins over the guess, and "No subject" sticks too.
      today.setDeadlineSubject('toddle:Physics lab report', null)
      expect(subjectOf('Physics lab report')).toBeNull()
      // His own deadline keeps its title and day.
      const own = today.deadlines(DAY).find((r) => r.title === 'Essay')!
      today.setDeadlineSubject(own.key, 'math-aa-hl')
      expect(today.deadlines(DAY).find((r) => r.key === own.key)).toMatchObject({
        title: 'Essay',
        due: '2026-12-03',
        subject: { id: 'math-aa-hl' }
      })
    })

    it('refuses an unknown subject or deadline, and a broken stored choice reads as none', () => {
      today.addDeadline({ title: 'Essay', due: '2026-12-03', subjectId: null }, DAY)
      const key = today.deadlines(DAY)[0].key
      expect(() => today.setDeadlineSubject(key, 'no-such-subject')).toThrow()
      expect(() => today.setDeadlineSubject('own:999', null)).toThrow()
      expect(() => today.setDeadlineSubject('nonsense', null)).toThrow()
      settings.set('deadline_subjects', '{broken')
      expect(today.deadlines(DAY)[0].title).toBe('Essay')
    })

    it('updates and removes his own deadline', () => {
      const [row] =
        (today.addDeadline({ title: 'Essay', due: '2026-12-03', subjectId: null }, '2026-12-01'),
        today.deadlines('2026-12-01'))
      today.updateDeadline(
        row.ownId!,
        { title: 'Essay v2', due: '2026-12-04', subjectId: null },
        '2026-12-01'
      )
      expect(today.deadlines('2026-12-01')[0]).toMatchObject({
        title: 'Essay v2',
        due: '2026-12-04'
      })
      today.removeDeadline(row.ownId!)
      expect(today.deadlines('2026-12-01')).toEqual([])
    })
  })
})

describe('TodayService in Russian', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('a Toddle sync error and a deadline refusal read in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    url = 'https://example.invalid/a.ics'
    await today.refreshToddle(async () => FEED('Essay', '20261121'))
    await today.refreshToddle(async () => {
      throw new TypeError('fetch failed')
    })
    expect(today.get('2026-11-19').toddle.error).toMatch(
      /^Не удалось связаться с Toddle; показаны сроки по состоянию на /
    )
    await today.refreshToddle(async () => '<html>Please sign in</html>')
    expect(today.get('2026-11-19').toddle.error).toMatch(/календар/)
    expect(() =>
      today.addDeadline({ title: '', due: '2026-11-20', subjectId: null }, '2026-11-19')
    ).toThrow('Напишите, что нужно сдать.')
  })
})

describe('TodayService: the exam countdown', () => {
  const subject = (
    name: string,
    examDate: string | null
  ): StoredProfile['profile']['subjects'][0] => ({
    name,
    level: null,
    subjectId: null,
    examDate,
    goal: null,
    topic: null,
    deadlineId: null
  })

  it('a new learner who gave no exam date gets no countdown, not a made-up one', () => {
    stored = {
      origin: 'setup',
      profile: { ...emptyProfile(), programmeKind: 'a-level' },
      updatedAt: ''
    }
    expect(today.get('2026-12-21')).toMatchObject({ examDate: null, daysLeft: null })
    stored = null
    expect(today.get('2026-12-21')).toMatchObject({ examDate: null, daysLeft: null })
  })

  it('counts to the soonest exam still to come from setup, past ones left out', () => {
    stored = {
      origin: 'setup',
      profile: {
        ...emptyProfile(),
        subjects: [
          subject('History', '2027-06-10'),
          subject('Maths', '2026-11-01'),
          subject('Art', '2027-05-20')
        ]
      },
      updatedAt: ''
    }
    expect(today.get('2026-12-21')).toMatchObject({ examDate: '2027-05-20', daysLeft: 150 })
  })

  it('the date he sets in Settings wins over everything', () => {
    stored = {
      origin: 'setup',
      profile: { ...emptyProfile(), subjects: [subject('Art', '2027-05-20')] },
      updatedAt: ''
    }
    today.set({ examDate: '2027-04-01' })
    expect(today.get('2026-12-21')).toMatchObject({ examDate: '2027-04-01', examDateSet: true })
  })
})
