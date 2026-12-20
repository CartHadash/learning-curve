import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { dbSettings } from '../../src/main/language/language-start'
import {
  homeNotes,
  readAppearance,
  setAppearance,
  writeAppearance
} from '../../src/main/home/home-ipc'
import { TOPICS } from '../../src/core/home/topics'
import type { TodayView } from '../../src/core/today/view'
import { FIRST_OPEN_CHOICE } from '../../src/shared/look'

// Made-up data only.
let db: Db
let graph: GraphRepo
let sessions: SessionsRepo
let reviews: ReviewsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  sessions = new SessionsRepo(db)
  reviews = new ReviewsRepo(db)
})

const todayView = (over: Partial<TodayView> = {}): Pick<TodayView, 'mistakes' | 'deadlines'> => ({
  mistakes: over.mistakes ?? [{ pattern: 'early-rounding', label: 'Rounding too early', count: 3 }],
  deadlines: over.deadlines ?? [
    {
      key: 'own:1',
      title: 'Lab report',
      due: '2026-12-07',
      source: 'own',
      ownId: 1,
      uid: null,
      subject: null
    }
  ]
})

describe('homeNotes', () => {
  it('gives at most three own notes and the seven days of this week', () => {
    const lesson = sessions.createSession('Calculus', 'sonnet').id
    const id = graph.addProposition('The chain rule multiplies derivatives', {
      kind: 'session',
      sourceId: lesson
    }).id
    const area = graph.ensureArea('Calculus')!
    graph.setIdeaFields(id, { areaId: area })
    db.prepare(
      'INSERT INTO idea_reviews (proposition_id, interval_days, due) VALUES (?, ?, ?)'
    ).run(id, 3, '2026-12-01')
    const res = homeNotes(
      { graph, sessions, reviews, today: { get: () => todayView() }, deadlines: () => true },
      '2026-12-04'
    )
    expect(res.own.map((n) => n.kind)).toEqual(['fading', 'mistake', 'deadline'])
    // Unnamed: its text stands in; its area's name comes along.
    expect(res.own[0]).toMatchObject({
      kind: 'fading',
      ideaId: id,
      name: 'The chain rule multiplies derivatives',
      area: 'Calculus'
    })
    expect(res.week).toHaveLength(7)
    expect(res.week[0].day).toBe('2026-11-30')
  })

  it('skips what he threw away, showing the next mistake and passing on thrown questions', () => {
    const settings = dbSettings(db)
    settings.set(
      'home.thrown',
      JSON.stringify([
        'mistake:early-rounding:3',
        'deadline:own:1:2026-12-07',
        'q:Why is the sky blue?'
      ])
    )
    const view = todayView({
      mistakes: [
        { pattern: 'early-rounding', label: 'Rounding too early', count: 3 },
        { pattern: 'sign-slip', label: 'Dropping a minus sign', count: 2 }
      ]
    })
    const res = homeNotes(
      { graph, sessions, reviews, today: { get: () => view }, deadlines: () => true, settings },
      '2026-12-04'
    )
    expect(res.own).toEqual([
      { kind: 'mistake', pattern: 'sign-slip', label: 'Dropping a minus sign', count: 2 }
    ])
    expect(res.thrown).toEqual(['q:Why is the sky blue?'])
  })

  it('brings a thrown mistake back once he makes it again', () => {
    const settings = dbSettings(db)
    settings.set('home.thrown', JSON.stringify(['mistake:early-rounding:3']))
    const again = todayView({
      mistakes: [{ pattern: 'early-rounding', label: 'Rounding too early', count: 4 }]
    })
    const res = homeNotes(
      { graph, sessions, reviews, today: { get: () => again }, deadlines: () => false, settings },
      '2026-12-04'
    )
    expect(res.own.map((n) => n.kind)).toEqual(['mistake'])
  })

  it('leaves deadline notes out when the extras are off', () => {
    const res = homeNotes(
      { graph, sessions, reviews, today: { get: () => todayView() }, deadlines: () => false },
      '2026-12-04'
    )
    expect(res.own.some((n) => n.kind === 'deadline')).toBe(false)
    expect(res.own.map((n) => n.kind)).toEqual(['mistake'])
  })

  it('counts this week’s sessions, answers and new ideas', () => {
    const lesson = sessions.createSession('Vectors', 'sonnet').id
    // Two answers given, one right and one wrong, and one check still open: two count.
    for (const verdict of ['correct', 'incorrect', null] as const) {
      const check = sessions.addCheck({
        sessionId: lesson,
        messageSeq: 1,
        kind: 'choice',
        prompt: 'Which?',
        options: ['a', 'b'],
        correctIndex: 0
      })
      if (verdict) sessions.answerCheck(check.id, { choiceIndex: 0 }, verdict)
    }
    graph.addProposition('A plane is fixed by a point and a normal', {
      kind: 'session',
      sourceId: lesson
    })
    const today = new Date()
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const res = homeNotes(
      {
        graph,
        sessions,
        reviews,
        today: { get: () => todayView({ mistakes: [], deadlines: [] }) },
        deadlines: () => true
      },
      day
    )
    const now = res.week.find((d) => d.today)!
    expect(now.sessions).toBe(1)
    expect(now.answers).toBe(2)
    expect(now.newIdeas).toBe(1)
  })
})

describe('appearance', () => {
  it('is all on with every topic until he changes it', () => {
    expect(readAppearance(dbSettings(db))).toEqual({
      notes: true,
      motion: true,
      topics: null,
      theme: 'dark',
      look: FIRST_OPEN_CHOICE,
      solid: false,
      sounds: true,
      soundVolume: 30
    })
  })

  it('keeps what he sets', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { notes: false })
    expect(readAppearance(settings)).toEqual({
      notes: false,
      motion: true,
      topics: null,
      theme: 'dark',
      look: FIRST_OPEN_CHOICE,
      solid: false,
      sounds: true,
      soundVolume: 30
    })
    writeAppearance(settings, { motion: false, topics: ['physics', 'maths'] })
    expect(readAppearance(settings)).toEqual({
      notes: false,
      motion: false,
      topics: ['physics', 'maths'],
      theme: 'dark',
      look: FIRST_OPEN_CHOICE,
      solid: false,
      sounds: true,
      soundVolume: 30
    })
  })

  it('keeps his look: one field at a time, with the rest as it was', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { look: { gradient: 'moss' } })
    expect(readAppearance(settings).look).toEqual({ ...FIRST_OPEN_CHOICE, gradient: 'moss' })
    const own = { h1: 300, h2: 20, k: 0.4 }
    writeAppearance(settings, { look: { gradient: 'own', own } })
    writeAppearance(settings, { look: { titleFont: 'literata', sand: 'more' } })
    expect(readAppearance(settings).look).toEqual({
      gradient: 'own',
      own,
      titleFont: 'literata',
      textFont: 'golos',
      sand: 'more',
      dot: 293
    })
    // A preset again: his own colours wait for him.
    writeAppearance(settings, { look: { gradient: 'ink' } })
    expect(readAppearance(settings).look).toMatchObject({ gradient: 'ink', own })
    // The rest of the appearance is untouched, and the old keys are as the old app left them.
    expect(readAppearance(settings)).toMatchObject({ notes: true, motion: true, theme: 'dark' })
    expect(settings.get('app_theme')).toBeNull()
  })

  it('the old app still opens data the new app saved: the look is one new key, and no old key moves', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { notes: false, motion: false, theme: 'dark', topics: ['physics'] })
    const OLD = ['home_notes', 'home_notes_motion', 'home_notes_topics', 'app_theme']
    const before = OLD.map((k) => settings.get(k))
    writeAppearance(settings, { look: { gradient: 'dusk', titleFont: 'literata', sand: 'less' } })
    expect(OLD.map((k) => settings.get(k))).toEqual(before)
    expect(JSON.parse(settings.get('app_look')!)).toEqual({
      ...FIRST_OPEN_CHOICE,
      gradient: 'dusk',
      titleFont: 'literata',
      sand: 'less'
    })
  })

  it('never stores a look it could not draw, and reads a damaged one as the first-open look', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, {
      look: { gradient: 'neon', own: { h1: 999, h2: 0, k: 5 }, textFont: 'comic' } as never
    })
    expect(readAppearance(settings).look).toEqual(FIRST_OPEN_CHOICE)
    writeAppearance(settings, { look: 'dark' as never })
    expect(readAppearance(settings).look).toEqual(FIRST_OPEN_CHOICE)
    settings.set('app_look', '{"gradient": "moss"')
    expect(readAppearance(settings).look).toEqual(FIRST_OPEN_CHOICE)
    settings.set('app_look', '{"gradient":"dusk","sand":"lots"}')
    expect(readAppearance(settings).look).toEqual({ ...FIRST_OPEN_CHOICE, gradient: 'dusk' })
  })

  it('a new look repaints the window backdrop, as a new theme does', () => {
    const settings = dbSettings(db)
    const applied: string[] = []
    setAppearance(settings, { look: { gradient: 'dusk' } }, (t) => applied.push(t))
    expect(applied).toEqual(['dark'])
    setAppearance(settings, { notes: false }, (t) => applied.push(t))
    expect(applied).toEqual(['dark'])
  })

  it('drops topics it does not know, and an empty list means every topic', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { topics: ['physics', 'astrology' as never] })
    expect(readAppearance(settings).topics).toEqual(['physics'])
    writeAppearance(settings, { topics: [] })
    expect(readAppearance(settings).topics).toBeNull()
  })

  it('stores every topic ticked as "all", so topics added later show too', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { topics: [...TOPICS] })
    expect(settings.get('home_notes_topics')).toBeNull()
    expect(readAppearance(settings).topics).toBeNull()
  })

  it('reads the theme as dark when none is stored or the value is unknown', () => {
    const settings = dbSettings(db)
    expect(readAppearance(settings).theme).toBe('dark')
    settings.set('app_theme', 'blue')
    expect(readAppearance(settings).theme).toBe('dark')
  })

  it('stores light, dark and system as they are', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { theme: 'dark' })
    expect(settings.get('app_theme')).toBe('dark')
    expect(readAppearance(settings).theme).toBe('dark')
    writeAppearance(settings, { theme: 'light' })
    expect(settings.get('app_theme')).toBe('light')
    writeAppearance(settings, { theme: 'system' })
    expect(settings.get('app_theme')).toBe('system')
    expect(readAppearance(settings).theme).toBe('system')
  })

  it('ignores an unknown theme', () => {
    const settings = dbSettings(db)
    writeAppearance(settings, { theme: 'dark' })
    writeAppearance(settings, { theme: 'blue' as never })
    expect(settings.get('app_theme')).toBe('dark')
  })

  it('applies the theme when it is set, and only when it is valid', () => {
    const settings = dbSettings(db)
    const applied: string[] = []
    setAppearance(settings, { theme: 'light' }, (t) => applied.push(t))
    setAppearance(settings, { theme: 'system' }, (t) => applied.push(t))
    setAppearance(settings, { theme: 'blue' as never }, (t) => applied.push(t))
    setAppearance(settings, { notes: false }, (t) => applied.push(t))
    expect(applied).toEqual(['light', 'system'])
  })
})

describe('StudyClock per lesson', () => {
  it('a beat from a lesson adds to that lesson only; the day still counts every beat', async () => {
    const { StudyClock } = await import('../../src/main/study/study-clock')
    const a = sessions.createSession('Vectors', 'sonnet')
    const b = sessions.createSession('Limits', 'sonnet')
    const clock = new StudyClock({ db, settings: dbSettings(db), today: () => '2026-12-13' })
    clock.beat(a.id)
    clock.beat(a.id)
    clock.beat()
    expect(clock.view(a.id).lessonSeconds).toBe(30)
    expect(clock.view(b.id).lessonSeconds).toBe(0)
    expect(clock.view().lessonSeconds).toBeUndefined()
    // Opened again later (a new clock, as after a restart), the lesson goes on from 30.
    const again = new StudyClock({ db, settings: dbSettings(db), today: () => '2026-12-14' })
    expect(again.beat(a.id).lessonSeconds).toBe(45)
    expect(clock.minutesBetween('2026-12-13', '2026-12-14').get('2026-12-13')).toBe(1)
  })

  it('with study time off, beats count nothing and the tutor hears of no sitting', async () => {
    const { StudyClock } = await import('../../src/main/study/study-clock')
    const a = sessions.createSession('Vectors', 'sonnet')
    let on = true
    const clock = new StudyClock({
      db,
      settings: dbSettings(db),
      today: () => '2026-12-13',
      counting: () => on
    })
    clock.beat(a.id)
    on = false
    clock.beat(a.id)
    clock.beat()
    expect(clock.view(a.id).lessonSeconds).toBe(15)
    expect(clock.minutesBetween('2026-12-13', '2026-12-14').get('2026-12-13')).toBe(0)
    expect(clock.current()).toBeNull()
    // Back on: the minutes already stored are still there, and the sitting is told again.
    on = true
    expect(clock.current()).not.toBeNull()
    expect(clock.beat(a.id).lessonSeconds).toBe(30)
  })
})
