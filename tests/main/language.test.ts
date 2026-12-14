import { describe, expect, it } from 'vitest'
import { currentLanguage, LanguageState } from '../../src/main/language/language'

function settings(init: Record<string, string> = {}): {
  get(k: string): string | null
  set(k: string, v: string | null): void
} {
  const m = new Map(Object.entries(init))
  return {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => (v === null ? m.delete(k) : m.set(k, v))
  }
}

describe('currentLanguage', () => {
  it('starts in English on an English Mac', () => {
    expect(currentLanguage(settings(), 'en-GB')).toBe('en')
  })

  it('starts in Russian on a Russian Mac', () => {
    expect(currentLanguage(settings(), 'ru-RU')).toBe('ru')
    expect(currentLanguage(settings(), 'ru')).toBe('ru')
  })

  it('keeps his own choice over the Mac language', () => {
    expect(currentLanguage(settings({ language: 'en' }), 'ru-RU')).toBe('en')
  })

  it('ignores a stored value that is not a language', () => {
    expect(currentLanguage(settings({ language: 'de' }), 'en-US')).toBe('en')
  })
})

describe('LanguageState', () => {
  it('stores a new choice, switches main-process text, and tells who listens', () => {
    const s = settings()
    const state = new LanguageState(s, 'en-GB')
    const heard: string[] = []
    state.onChange((l) => heard.push(l))
    expect(state.get()).toBe('en')
    expect(state.i18n.t('common.cancel')).toBe('Cancel')
    expect(state.set('ru')).toBe('ru')
    expect(s.get('language')).toBe('ru')
    expect(state.get()).toBe('ru')
    expect(state.i18n.t('common.cancel')).toBe('Отмена')
    expect(heard).toEqual(['ru'])
  })

  it('refuses something that is not a language', () => {
    const state = new LanguageState(settings(), 'en-GB')
    expect(() => state.set('de' as never)).toThrow()
  })
})
