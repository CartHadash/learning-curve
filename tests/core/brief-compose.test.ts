import { describe, expect, it } from 'vitest'
import { composeBrief } from '../../src/core/brief/compose'
import { makeI18n, tEn } from '../../src/shared/i18n'
import { en, ru } from '../../src/shared/locales'
import { isEmptyDay, type LearningView } from '../../src/core/brief/learning'
import type { TodayView } from '../../src/core/today/view'

const view = (over: Partial<TodayView> = {}): TodayView => ({
  date: '2026-11-19',
  examDate: '2027-05-01',
  daysLeft: 163,
  deadlines: [
    {
      key: 'toddle:a',
      title: 'Business IA draft',
      due: '2026-11-20',
      source: 'toddle',
      ownId: null,
      uid: 'a',
      subject: { id: 'bm', name: 'Business management HL', colour: '#60A5FA' }
    },
    {
      key: 'own:1',
      title: 'Physics lab report',
      due: '2026-11-24',
      source: 'own',
      ownId: 1,
      uid: null,
      subject: null
    }
  ],
  plan: [
    {
      kind: 'deadline',
      title: 'Business IA draft',
      why: 'due tomorrow · Business management HL',
      action: { type: 'lesson', goal: 'x' }
    },
    {
      kind: 'gap',
      title: 'Lines in 3D',
      why: 'Exam gap: you understand it, but you score 58% in papers',
      action: { type: 'paper', subjectId: 'm', subjectName: 'M', topic: 'Lines in 3D' }
    }
  ],
  mistakes: [
    { pattern: 'rounding', label: 'Early rounding', count: 3 },
    { pattern: 'hence', label: '“Hence” not used', count: 2 }
  ],
  toddle: { connected: true, error: null, fetchedAt: null },
  ...over
})

const learning = (over: Partial<LearningView> = {}): LearningView => ({
  learned: null,
  fading: { count: 0, names: [] },
  openLesson: null,
  nextIdea: null,
  examTools: true,
  ...over
})

type OpenLesson = NonNullable<LearningView['openLesson']>
const lesson = (over: Partial<OpenLesson> = {}): OpenLesson => ({
  name: 'Pandas basics',
  step: null,
  recent: true,
  ...over
})

const EXAM_WORDS = /exam|due|Due soon|Suggestions|Watch out|IA draft/i
const EXAM_WORDS_RU = /экзамен|срок|Совет|ошибк/i

describe('composeBrief', () => {
  it('with exam tools on, keeps the countdown and the exam sections', () => {
    const b = composeBrief(view(), learning({ nextIdea: 'Joins' }))
    expect(b.title).toContain('Thursday 19 November')
    expect(b.title).toContain('163 days to your exams')
    expect(b.text).toContain('• Tomorrow: Business IA draft (Business management HL)')
    expect(b.text).toContain('• Tue 24 Nov: Physics lab report')
    expect(b.text).toContain('Suggestions for today')
    expect(b.text).toContain('1. Business IA draft: due tomorrow · Business management HL')
    expect(b.text).toContain('Watch out for: early rounding (3 times), “hence” not used (2)')
    expect(b.body).toContain('Business IA draft due tomorrow')
    expect(b.body).not.toContain('suggestion')
  })

  it('with exam tools off, no exam word appears anywhere', () => {
    for (const l of [
      learning({ examTools: false, nextIdea: 'Joins' }),
      learning({ examTools: false }),
      learning({ examTools: false, openLesson: lesson(), fading: { count: 3, names: ['A'] } })
    ]) {
      const b = composeBrief(view(), l)
      for (const s of [b.title, b.body, b.text]) expect(s).not.toMatch(EXAM_WORDS)
    }
  })

  it('with exam tools on but no exam date, the greeting counts down to nothing', () => {
    const b = composeBrief(view({ examDate: null, daysLeft: null }), learning({ examTools: true }))
    expect(b.text).not.toMatch(/days? to your exams/)
    expect(b.text).not.toMatch(/null|undefined|NaN/)
  })

  it('names what he learned yesterday, three at most', () => {
    const five = composeBrief(
      view(),
      learning({
        learned: { day: '2026-11-18', names: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Eps'] }
      })
    ).text
    expect(five).toContain('Alpha, Beta, Gamma + 2 more')
    expect(five).not.toContain('Delta')
    const two = composeBrief(
      view(),
      learning({ learned: { day: '2026-11-18', names: ['A', 'B'] } })
    )
    expect(two.text).toContain('A and B')
    const three = composeBrief(
      view(),
      learning({ learned: { day: '2026-11-18', names: ['A', 'B', 'C'] } })
    )
    expect(three.text).toContain('A, B and C')
  })

  it('names the weekday for an earlier day', () => {
    const l = learning({ learned: { day: '2026-11-17', names: ['A'] } })
    expect(composeBrief(view(), l).text).toContain('On Tuesday')
    expect(composeBrief(view(), l, makeI18n('ru').t, 'ru').text).toContain('Во вторник')
  })

  it('says "Last <weekday>" for exactly a week ago, and the plain weekday nearer', () => {
    const week = learning({ learned: { day: '2026-11-12', names: ['A'] } })
    expect(composeBrief(view(), week).text).toContain('Last Thursday')
    const ruWeek = composeBrief(view(), week, makeI18n('ru').t, 'ru').text
    expect(ruWeek).toContain('В прошлый четверг')
    const fri = learning({ learned: { day: '2026-11-13', names: ['A'] } })
    expect(composeBrief(view(), fri).text).toContain('On Friday')
    expect(composeBrief(view(), fri).text).not.toContain('Last')
    const wed = learning({ learned: { day: '2026-11-11', names: ['A'] } })
    expect(composeBrief(view({ date: '2026-11-18' }), wed, makeI18n('ru').t, 'ru').text).toContain(
      'В прошлую среду'
    )
  })

  it('counts what is fading and the minutes a review takes', () => {
    const t = composeBrief(
      view(),
      learning({ fading: { count: 7, names: ['Masks', 'Groupby'] } })
    ).text
    expect(t).toContain('7 ideas')
    expect(t).toContain('Masks and Groupby')
    expect(t).toContain('5 minutes')
  })

  const days = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)

  it('says the minutes once when the small thing is a review, on every day', () => {
    for (const date of days) {
      const t = composeBrief(
        view({ date }),
        learning({ fading: { count: 21, names: ['Masks', 'Groupby'] } })
      ).text
      expect(t.match(/\d+ minutes?/g), t).toHaveLength(1)
      expect(t).toMatch(/One small thing.*5 minutes/)
    }
  })

  it('keeps the minutes on the fading line when the small thing is something else', () => {
    for (const date of days) {
      const t = composeBrief(
        view({ date }),
        learning({ openLesson: lesson(), fading: { count: 3, names: ['Masks'] } })
      ).text
      expect(t.match(/\d+ minutes?/g), t).toHaveLength(1)
      expect(t).toMatch(/fad.*3 minutes/)
    }
  })

  it('never claims a few minutes bring back every fading idea', () => {
    for (const date of days)
      for (const lessonOpen of [true, false]) {
        const t = composeBrief(
          view({ date }),
          learning({
            openLesson: lessonOpen ? lesson() : null,
            fading: { count: 21, names: ['Masks', 'Groupby'] }
          })
        ).text
        expect(t).not.toMatch(/bring/i)
      }
  })

  it('says which step the open lesson is at, or that it is still planned', () => {
    const at = composeBrief(
      view(),
      learning({ openLesson: lesson({ step: { n: 3, total: 6, title: 'Boolean masks' } }) })
    ).text
    expect(at).toContain('step 3 of 6')
    expect(at).toContain('Boolean masks')
    const planning = composeBrief(view(), learning({ openLesson: lesson() })).text
    expect(planning).toMatch(/planning|planned/)
  })

  it('suggests one small thing, in the body and the text', () => {
    const b = composeBrief(view({ deadlines: [] }), learning({ openLesson: lesson() }))
    expect(b.body).toMatch(/^One small thing/)
    expect(b.body).toContain('Pandas basics')
    const sentence = b.body.split(' · ')[0]
    expect(b.text).toContain(sentence)
  })

  it('an empty day invites a first lesson and mentions nothing else', () => {
    const l = learning({ examTools: false })
    expect(isEmptyDay(l)).toBe(true)
    const b = composeBrief(view(), l)
    expect([tEn('main.brief.learning.empty.a'), tEn('main.brief.learning.empty.b')]).toContain(
      b.body
    )
    expect(b.text).toContain(b.body)
    expect(b.text).not.toMatch(/Yesterday|fading|open lesson/)
  })

  it('not empty, nothing to suggest, exam tools off: a quiet line', () => {
    const b = composeBrief(
      view(),
      learning({ examTools: false, learned: { day: '2026-11-18', names: ['A'] } })
    )
    expect(b.body).toMatch(/Nothing is waiting|A free day/)
  })

  it('reads differently each day, and the same all day', () => {
    const l = learning({ openLesson: lesson(), fading: { count: 2, names: ['A', 'B'] } })
    const texts = Array.from(
      { length: 14 },
      (_, i) => composeBrief(view({ date: `2026-11-${String(i + 1).padStart(2, '0')}` }), l).text
    )
    expect(new Set(texts).size).toBeGreaterThanOrEqual(2)
    expect(composeBrief(view(), l)).toEqual(composeBrief(view(), l))
  })

  it('acronyms at the start of a line keep their capitals', () => {
    const { text } = composeBrief(
      view({
        plan: [
          {
            kind: 'deadline',
            title: 'Draft',
            why: 'IA draft due tomorrow',
            action: { type: 'lesson', goal: 'x' }
          }
        ],
        mistakes: [{ pattern: 'gdc', label: 'GDC use', count: 2 }]
      }),
      learning()
    )
    expect(text).toContain('IA draft due tomorrow')
    expect(text).toContain('GDC use')
    expect(text).not.toMatch(/iA draft|gDC/)
  })
})

describe('composeBrief in Russian', () => {
  const ru_ = makeI18n('ru').t

  it('titles with a Russian greeting and exam countdown when exam tools are on', () => {
    const b = composeBrief(view(), learning({ nextIdea: 'Соединения' }), ru_, 'ru')
    expect(b.title).toContain('Четверг, 19 ноября')
    expect(b.title).toContain('163 дня')
    expect(b.text).toContain('• Завтра: Business IA draft (Business management HL)')
    expect(b.text).toContain('• Вт, 24 ноября: Physics lab report')
    expect(b.text).not.toMatch(/Good morning|Due soon|Watch out/)
  })

  it('with exam tools off, no exam word appears', () => {
    const b = composeBrief(
      view(),
      learning({ examTools: false, nextIdea: 'Соединения' }),
      ru_,
      'ru'
    )
    for (const s of [b.title, b.body, b.text]) expect(s).not.toMatch(EXAM_WORDS_RU)
  })

  it('declines ideas and minutes', () => {
    for (const [n, word] of [
      [1, '1 идея'],
      [2, '2 идеи'],
      [5, '5 идей'],
      [21, '21 идея']
    ] as const) {
      const t = composeBrief(
        view(),
        learning({ fading: { count: n, names: ['Маски'] } }),
        ru_,
        'ru'
      ).text
      expect(t).toContain(word)
    }
    for (const [n, word] of [
      [1, '1 минуту'],
      [2, '2 минуты'],
      [5, '5 минут']
    ] as const) {
      const t = composeBrief(
        view(),
        learning({ fading: { count: n, names: ['Маски'] } }),
        ru_,
        'ru'
      ).text
      expect(t).toContain(word)
    }
  })

  const days = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)

  it('says the minutes once when the small thing is a review, and never promises to bring them all back', () => {
    for (const date of days) {
      const t = composeBrief(
        view({ date }),
        learning({ fading: { count: 21, names: ['Маски', 'Группировка'] } }),
        ru_,
        'ru'
      ).text
      expect(t.match(/\d+ минут/g), t).toHaveLength(1)
      expect(t).not.toMatch(/верн/i)
    }
  })

  it('names 21 or 31 fading ideas as the most faded, not as the whole set', () => {
    for (const date of days)
      for (const n of [21, 31]) {
        const t = composeBrief(
          view({ date }),
          learning({ fading: { count: n, names: ['Маски', 'Группировка'] } }),
          ru_,
          'ru'
        ).text
        expect(t).toMatch(/(сильнее|больше) всего Маски и Группировка/)
        expect(t).toContain(`${n} идея`)
      }
  })

  it('names a single fading idea plainly', () => {
    for (const date of days) {
      const t = composeBrief(
        view({ date }),
        learning({ fading: { count: 1, names: ['Маски'] } }),
        ru_,
        'ru'
      ).text
      expect(t).toContain('1 идея: Маски')
      expect(t).not.toContain('всего')
    }
  })

  it('is all Russian when exam tools are off and the names are Russian', () => {
    const b = composeBrief(
      view(),
      learning({
        examTools: false,
        learned: { day: '2026-11-18', names: ['Маски', 'Группировка'] },
        fading: { count: 3, names: ['Срезы'] },
        openLesson: lesson({ name: 'Основы', step: { n: 2, total: 5, title: 'Индексы' } })
      }),
      ru_,
      'ru'
    )
    for (const s of [b.title, b.body, b.text]) expect(s).not.toMatch(/[A-Za-z]/)
  })
})

describe('the learning copy', () => {
  it('has no em dash', () => {
    const walk = (o: unknown): string[] =>
      typeof o === 'string' ? [o] : Object.values(o as object).flatMap(walk)
    for (const d of [en, ru]) {
      const brief = (d as unknown as { main: { brief: { learning: object } } }).main.brief.learning
      for (const v of walk(brief)) expect(v).not.toContain('—')
    }
  })
})
