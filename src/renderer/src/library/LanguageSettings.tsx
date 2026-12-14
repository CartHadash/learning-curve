import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGUAGES, isLanguage, type Language } from '../../../shared/i18n'
import { chooseLanguage } from '../app/language'
import { clean } from '../subjects/errors'
import { SettingRow } from '../settings/SettingRow'
import { RunSetupAgain } from '../setup/RunSetupAgain'

/**
 * Settings › General: Language (Russian version design 2026-12-03, §4) and Run setup again. The
 * language applies at once: every screen re-renders in place in the new language, nothing
 * remounts, so a lesson that is streaming keeps streaming.
 */
export function LanguageSettings(): JSX.Element {
  const { t, i18n } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const current: Language = isLanguage(i18n.language) ? i18n.language : 'en'

  const choose = (lng: Language): void => {
    setError(null)
    chooseLanguage(i18n, lng).catch((e: unknown) => setError(clean(e)))
  }

  return (
    <div className="setting-rows">
      <SettingRow title={t('library.language.title')} description={t('settings.language_text')}>
        {(labelId) => (
          <div className="text-size language-choice" role="radiogroup" aria-labelledby={labelId}>
            {LANGUAGES.map((l) => (
              <label key={l.id} className="text-size-option" data-selected={current === l.id}>
                <input
                  type="radio"
                  name="app-language"
                  checked={current === l.id}
                  onChange={() => choose(l.id)}
                />
                {l.label}
              </label>
            ))}
          </div>
        )}
      </SettingRow>
      {error && <p className="error small">{error}</p>}
      <RunSetupAgain />
    </div>
  )
}
