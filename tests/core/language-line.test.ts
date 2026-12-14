import { describe, expect, it } from 'vitest'
import { languageLine, withLanguage } from '../../src/core/language/language-line'

describe('languageLine', () => {
  it('adds nothing in English, so English prompts stay byte-identical', () => {
    expect(languageLine('en')).toBe('')
    expect(withLanguage('SYSTEM', 'en')).toBe('SYSTEM')
  })

  it('in Russian, gives one fixed paragraph covering the six rules', () => {
    const line = languageLine('ru')
    expect(line).toMatch(/in Russian/)
    expect(line).toMatch(/code, LaTeX/i)
    expect(line).toMatch(/decimal point/)
    expect(line).toMatch(/English term in brackets/)
    expect(line).toMatch(/command terms/)
    expect(line).toMatch(/never translate/i)
    expect(languageLine('ru')).toBe(line)
  })

  it('for work on his existing ideas, keeps each idea in the language it came from', () => {
    expect(languageLine('en', 'keep')).toBe('')
    const keep = languageLine('ru', 'keep')
    expect(keep).not.toBe(languageLine('ru'))
    expect(keep).toMatch(/language of the ideas it comes from/)
    expect(keep).toMatch(/never translate/i)
    expect(keep).not.toMatch(/written in Russian/)
    expect(withLanguage('SYSTEM', 'ru', 'keep')).toBe(`SYSTEM\n\n${keep}`)
  })

  it('goes at the very end of a system prompt', () => {
    const out = withLanguage('SYSTEM', 'ru')
    expect(out.startsWith('SYSTEM\n\n')).toBe(true)
    expect(out.endsWith(languageLine('ru'))).toBe(true)
  })
})
