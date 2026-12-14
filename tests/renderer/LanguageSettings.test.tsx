// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider, useTranslation } from 'react-i18next'
import type { JSX } from 'react'
import { makeI18n } from '../../src/shared/i18n'
import { LanguageSettings } from '../../src/renderer/src/library/LanguageSettings'
import { TeacherText } from '../../src/renderer/src/lesson/TeacherText'

const invoke = vi.fn()

beforeEach(() => {
  invoke.mockReset()
  invoke.mockImplementation((channel: string, p: { language?: string }) =>
    Promise.resolve(channel === 'settings:set-language' ? p.language : 'en')
  )
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: () => () => undefined }
})
afterEach(cleanup)

function Cancel(): JSX.Element {
  const { t } = useTranslation()
  return <button>{t('common.cancel')}</button>
}

describe('LanguageSettings', () => {
  it('names each language in its own language', () => {
    render(
      <I18nextProvider i18n={makeI18n('en')}>
        <LanguageSettings />
      </I18nextProvider>
    )
    expect(screen.getByRole('radio', { name: 'English' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Русский' })).toBeTruthy()
  })

  it('switches the whole screen to Russian at once, without remounting it', async () => {
    const i18n = makeI18n('en')
    render(
      <I18nextProvider i18n={i18n}>
        <Cancel />
        <TeacherText markdown="Velocity is the rate of change of position." />
        <LanguageSettings />
      </I18nextProvider>
    )
    const word = screen.getByText(/Velocity/)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'Русский' }))
    })
    expect(invoke).toHaveBeenCalledWith('settings:set-language', { language: 'ru' })
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('ru')
    // The lesson text on screen is the same node: a stream being shown is not interrupted.
    expect(screen.getByText(/Velocity/)).toBe(word)
  })
})
