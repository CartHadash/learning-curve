import { afterEach, describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { LanguageState } from '../../src/main/language/language'
import { mainLocale, setMainI18n, tMain } from '../../src/main/language/i18n'

afterEach(() => setMainI18n(makeI18n('en')))

describe('tMain', () => {
  it('speaks English until told otherwise', () => {
    expect(tMain('common.cancel')).toBe('Cancel')
  })

  it('follows the live language the moment he switches it', () => {
    const m = new Map<string, string>()
    const state = new LanguageState(
      { get: (k) => m.get(k) ?? null, set: (k, v) => (v === null ? m.delete(k) : m.set(k, v)) },
      'en-GB'
    )
    setMainI18n(state.i18n)
    expect(tMain('common.cancel')).toBe('Cancel')
    state.set('ru')
    expect(tMain('common.cancel')).toBe('Отмена')
    expect(mainLocale()).toBe('ru')
  })
})
