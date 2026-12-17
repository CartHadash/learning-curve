import { afterEach, describe, expect, it } from 'vitest'
import { dbFailureText } from '../../src/main/app/db-failure'
import { NewerDatabaseError } from '../../src/main/db/migrations'
import { setMainI18n } from '../../src/main/language/i18n'
import { makeI18n } from '../../src/shared/i18n'

afterEach(() => setMainI18n(makeI18n('en')))

describe('dbFailureText', () => {
  it('says the data could not be opened, why, and that nothing was changed', () => {
    const text = dbFailureText(new Error('file is not a database'))
    expect(text.message).toBe("Learning Curve can't open your data")
    expect(text.detail).toContain('(file is not a database)')
    expect(text.detail).toContain('nothing was changed or deleted')
    expect(text.buttons).toEqual(['Show data folder', 'Quit'])
  })

  it('tells a newer database apart, pointing at the latest version', () => {
    const text = dbFailureText(new NewerDatabaseError(99))
    expect(text.message).toBe('Your data is from a newer version of Learning Curve')
    expect(text.detail).toContain('Install the latest version')
  })

  it('speaks Russian, with a capitalised Вы', () => {
    setMainI18n(makeI18n('ru'))
    const text = dbFailureText(new Error('x'))
    expect(text.message).toBe('Learning Curve не может открыть Ваши данные')
    expect(text.buttons[1]).toBe('Выйти')
  })
})
