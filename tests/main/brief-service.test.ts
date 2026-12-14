import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'
import { BriefService } from '../../src/main/brief/brief-service'
import type { TodayView } from '../../src/core/today/view'
import type { LearningView } from '../../src/core/brief/learning'

const VIEW: TodayView = {
  date: '2026-11-19',
  examDate: '2027-05-01',
  daysLeft: 163,
  deadlines: [],
  plan: [],
  mistakes: [],
  toddle: { connected: false, error: null, fetchedAt: null }
}

const EMPTY: LearningView = {
  learned: null,
  fading: { count: 0, names: [] },
  openLesson: null,
  nextIdea: null,
  examTools: true
}
let LEARNING: LearningView = EMPTY
let settings: Map<string, string>
let notes: string[]
let messages: string[]
let telegramFails: boolean
let clock: Date
let linked: boolean
const make = (telegram = true): BriefService =>
  new BriefService({
    settings: {
      get: (k) => settings.get(k) ?? null,
      set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
    },
    today: () => VIEW,
    learning: () => LEARNING,
    refresh: async () => undefined,
    notify: (title, body) => void notes.push(title, body),
    telegram: () =>
      telegram && linked
        ? async (text) => {
            if (telegramFails) throw new Error('offline')
            messages.push(text)
          }
        : null,
    now: () => clock
  })

beforeEach(() => {
  settings = new Map()
  LEARNING = EMPTY
  notes = []
  messages = []
  telegramFails = false
  linked = true
  clock = new Date(2026, 10, 19, 7, 31)
})

describe('BriefService', () => {
  it('is due only when on, after the time, and not sent today', () => {
    const b = make()
    expect(b.due()).toBe(false)
    b.set({ on: true })
    expect(b.settings()).toEqual({
      on: true,
      time: '07:30',
      mac: true,
      telegram: true,
      lastSent: null,
      lastSentAt: null
    })
    expect(b.due()).toBe(true)
    clock = new Date(2026, 10, 19, 7, 0)
    expect(b.due()).toBe(false)
  })

  it('the app and the hidden run firing together send once', async () => {
    const a = make()
    const b = make()
    a.set({ on: true })
    const [r1, r2] = await Promise.all([a.send(), b.send()])
    expect(notes).toHaveLength(2)
    expect([r1.skipped, r2.skipped].filter(Boolean)).toEqual(['Already sent today.'])
  })

  it('a Mac asleep at 07:30 sends once when it wakes', async () => {
    const b = make()
    b.set({ on: true })
    clock = new Date(2026, 10, 19, 9, 0)
    expect(b.due()).toBe(true)
    await b.send()
    expect(b.due()).toBe(false)
    expect(notes).toHaveLength(2)
  })

  it('Telegram failing or missing still sends the Mac notification; all failing frees the day', async () => {
    telegramFails = true
    const b = make()
    b.set({ on: true })
    expect((await b.send()).sent).toEqual(['mac'])
    // Telegram is still owed today (the Wi-Fi was not back yet), but not retried at once.
    expect(b.due()).toBe(false)
    clock = new Date(2026, 10, 19, 7, 45)
    telegramFails = false
    expect(b.due()).toBe(true)
    expect((await b.send()).sent).toEqual(['telegram'])
    expect(notes).toHaveLength(2)
    expect(b.due()).toBe(false)
    // Every channel failing frees the day (after a short wait before trying again).
    settings.clear()
    telegramFails = true
    const c = new BriefService({
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      today: () => VIEW,
      learning: () => LEARNING,
      refresh: async () => undefined,
      notify: () => {
        throw new Error('notifications off')
      },
      telegram: () => async () => {
        throw new Error('offline')
      },
      now: () => clock
    })
    c.set({ on: true })
    expect((await c.send()).sent).toEqual([])
    clock = new Date(clock.getTime() + 11 * 60_000)
    expect(c.due()).toBe(true)
  })

  it('send now works even when sent already, and rejects a bad time', async () => {
    const b = make()
    b.set({ on: true })
    await b.send()
    expect((await b.send({ force: true })).sent).toEqual(['mac', 'telegram'])
    expect(() => b.set({ time: '25:00' })).toThrow(/time/)
  })
  it('a bot linked after the app started is used, and a send that crashes frees the day', async () => {
    linked = false
    const b = make()
    b.set({ on: true })
    expect((await b.send({ force: true })).sent).toEqual(['mac'])
    linked = true
    expect((await b.send({ force: true })).sent).toEqual(['mac', 'telegram'])
    settings.clear()
    const broken = new BriefService({
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      today: () => {
        throw new Error('database locked')
      },
      learning: () => LEARNING,
      refresh: async () => undefined,
      notify: () => undefined,
      telegram: () => null,
      now: () => clock
    })
    broken.set({ on: true })
    await expect(broken.send()).rejects.toThrow(/locked/)
    expect(settings.get('brief_last_mac')).toBeUndefined()
  })

  it('the Mac notification is titled with the greeting', async () => {
    LEARNING = {
      ...EMPTY,
      openLesson: { name: 'Pandas basics', step: null, recent: true }
    }
    const b = make()
    b.set({ on: true })
    await b.send()
    expect(notes[0]).toContain('Thursday 19 November')
    expect(notes[1]).toMatch(/^One small thing/)
  })

  it('remembers when it was last sent, for the "Sent today at" line', async () => {
    const b = make()
    b.set({ on: true })
    expect(b.settings().lastSentAt).toBeNull()
    await b.send()
    expect(b.settings().lastSentAt).toBe(clock.toISOString())
  })
})

describe('BriefService in Russian', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('sends the brief and its answers in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    const b = make()
    b.set({ on: true })
    await b.send()
    expect(messages[0]).toMatch(/(Доброе утро|С добрым утром)\. Четверг, 19 ноября/)
    expect((await b.send()).skipped).toBe('Сегодня сводка уже отправлена.')
    expect(() => b.set({ time: '7.30' })).toThrow(/ЧЧ:ММ/)
  })
})
