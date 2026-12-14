import { describe, expect, it } from 'vitest'
import { en, ru } from '../../src/shared/locales'
import { LANGUAGES, isLanguage, makeI18n } from '../../src/shared/i18n'
import { TOPICS } from '../../src/core/home/topics'

/** Every leaf of a nested dictionary as "a.b.c" → value. */
function flatten(obj: object, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object') for (const [kk, vv] of flatten(v, key)) out.set(kk, vv)
    else out.set(key, v)
  }
  return out
}

const PLURAL = /_(zero|one|two|few|many|other)$/
/** A key without its plural suffix, so en's _one/_other and ru's _one/_few/_many/_other match. */
const base = (k: string): string => k.replace(PLURAL, '')

const flatEn = flatten(en)
const flatRu = flatten(ru)

describe('the dictionaries', () => {
  it('have the same keys in English and Russian (plural forms aside)', () => {
    const enKeys = [...new Set([...flatEn.keys()].map(base))].sort()
    const ruKeys = [...new Set([...flatRu.keys()].map(base))].sort()
    expect(ruKeys).toEqual(enKeys)
  })

  it('have no empty values', () => {
    for (const [k, v] of [...flatEn, ...flatRu]) {
      expect(typeof v, k).toBe('string')
      expect((v as string).trim(), k).not.toBe('')
    }
  })

  it('give Russian all four plural forms wherever English has a plural', () => {
    for (const k of flatEn.keys()) {
      if (!k.endsWith('_one')) continue
      const b = base(k)
      for (const form of ['_one', '_few', '_many', '_other'])
        expect(flatRu.has(b + form), b + form).toBe(true)
    }
  })

  it('keep every {{placeholder}} of an English value in its Russian one', () => {
    for (const [k, v] of flatEn) {
      const vars = (v as string).match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []
      const ruForms = [...flatRu].filter(([rk]) => base(rk) === base(k))
      for (const [rk, rv] of ruForms)
        for (const name of vars) expect(rv as string, `${rk} needs ${name}`).toContain(name)
    }
  })
})

describe('the flashcard copy (guide and flashcards, Task 5)', () => {
  it('English copy has no em dash (every en value)', () => {
    const dashed = [...flatEn].filter(([, v]) => (v as string).includes('—')).map(([k]) => k)
    expect(dashed).toEqual([])
  })

  it('the new Russian copy has none', () => {
    const fresh = [...flatRu].filter(
      ([k]) =>
        k.startsWith('graph.cards.') ||
        k === 'app.shortcuts.flip_card' ||
        k === 'app.shortcuts.grade_card'
    )
    expect(fresh.length).toBeGreaterThan(15)
    for (const [k, v] of fresh) expect(v as string, k).not.toContain('—')
  })
})

describe('the guide (guide and flashcards, Task 7)', () => {
  it('has no em dash anywhere in its Russian copy', () => {
    const guide = [...flatRu].filter(
      ([k]) => k.startsWith('guide.') || k === 'settings.sections.guide'
    )
    expect(guide.length).toBeGreaterThan(15)
    for (const [k, v] of guide) expect(v as string, k).not.toContain('—')
  })

  it('addresses the reader with a capitalised Вы, never a lower-case one', () => {
    const guide = [...flatRu].filter(([k]) => k.startsWith('guide.'))
    for (const [k, v] of guide)
      expect(v as string, k).not.toMatch(
        /(^|[^А-Яа-яЁё])(вы|вас|вам|вами|ваш[а-яё]*)(?![А-Яа-яЁё])/u
      )
  })
})

describe('the Russian papers screens', () => {
  it('number the questions in Russian, beside the Russian marks tag', () => {
    const t = makeI18n('ru').t
    expect(t('papers.attempt.question_of', { position: 3, total: 10 })).toBe('Вопрос 3 из 10')
    expect(t('papers.paper.question', { position: 3 })).toBe('Вопрос 3')
  })
})

describe('makeI18n', () => {
  it('counts lessons the Russian way: 1, 2, 5, 11, 21 and 22', () => {
    const t = makeI18n('ru').t
    const say = (n: number): string => t('common.lessons_count', { count: n })
    expect([1, 2, 5, 11, 21, 22].map(say)).toEqual([
      '1 урок',
      '2 урока',
      '5 уроков',
      '11 уроков',
      '21 урок',
      '22 урока'
    ])
  })

  it('counts trails and ideas the Russian way: 1, 2 and 5', () => {
    const t = makeI18n('ru').t
    const say = (n: number): string =>
      t('graph.chains.count', {
        chains: t('graph.chains.chain_count', { count: n }),
        ideas: t('graph.chains.idea_count', { count: n })
      })
    expect([1, 2, 5].map(say)).toEqual(['1 тропа · 1 идея', '2 тропы · 2 идеи', '5 троп · 5 идей'])
  })

  it('speaks English by default', () => {
    const t = makeI18n('en').t
    expect(t('common.cancel')).toBe('Cancel')
    expect(t('common.lessons_count', { count: 1 })).toBe('1 lesson')
    expect(t('common.lessons_count', { count: 3 })).toBe('3 lessons')
  })

  it('types keys from the English dictionary, so a wrong key fails the type check', () => {
    const t = makeI18n('en').t
    // @ts-expect-error: not a key in en.json (typecheck fails if this line stops being an error)
    expect(t('no.such.key')).toBe('no.such.key')
  })

  it('names each language in its own language', () => {
    expect(LANGUAGES).toEqual([
      { id: 'en', label: 'English' },
      { id: 'ru', label: 'Русский' }
    ])
    expect(isLanguage('ru')).toBe(true)
    expect(isLanguage('de')).toBe(false)
  })
})

describe('the start screen’s words (start screen design 2026-12-04)', () => {
  type Question = { topic: string; title: string; prompt: string }
  const questions = (l: 'en' | 'ru'): Question[] =>
    makeI18n(l).t('home.questions', { returnObjects: true }) as unknown as Question[]

  it('have the same questions, topic by topic, in both languages', () => {
    const e = questions('en')
    const r = questions('ru')
    expect(e.length).toBeGreaterThanOrEqual(36)
    expect(r.map((q) => q.topic)).toEqual(e.map((q) => q.topic))
  })

  it('use only known topics, each at least twice, with short titles', () => {
    for (const l of ['en', 'ru'] as const) {
      const qs = questions(l)
      for (const topic of TOPICS)
        expect(qs.filter((q) => q.topic === topic).length).toBeGreaterThanOrEqual(2)
      for (const q of qs) {
        expect(TOPICS as readonly string[]).toContain(q.topic)
        expect(q.title.length, q.title).toBeLessThanOrEqual(48)
        expect(q.prompt.length, q.title).toBeGreaterThan(q.title.length)
      }
    }
  })

  it('count the week the Russian way', () => {
    const t = makeI18n('ru').t
    expect(t('home.week.days', { count: 1 })).toBe('1 день')
    expect(t('home.week.days', { count: 3 })).toBe('3 дня')
    expect(t('home.week.days', { count: 5 })).toBe('5 дней')
  })

  it('name every topic in both languages', () => {
    for (const l of ['en', 'ru'] as const) {
      const t = makeI18n(l).t
      for (const topic of TOPICS) expect(t(`home.topics.${topic}`)).not.toBe(`home.topics.${topic}`)
    }
  })
})
