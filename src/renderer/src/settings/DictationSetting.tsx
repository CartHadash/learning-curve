import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { DICTATION_LANGUAGES, type DictationLanguage } from '../../../core/dictation/words'
import { LANGUAGES } from '../../../shared/i18n'
import { loadDictationPrefs, setDictationPrefs, useDictationPrefs } from '../dictation/prefs'
import { SettingRow } from './SettingRow'

/** Settings › General: the language he dictates in. The dot itself always sits in the box. */
export function DictationSetting(): JSX.Element {
  const { t } = useTranslation()
  const prefs = useDictationPrefs()
  useEffect(loadDictationPrefs, [])
  const languageName = (l: DictationLanguage): string =>
    l === 'app'
      ? t('settings.general.dictation_language_app')
      : (LANGUAGES.find((known) => known.id === l)?.label ?? l)
  return (
    <div className="setting-rows">
      <SettingRow
        title={t('settings.general.dictation_language_title')}
        description={t('settings.general.dictation_language_text')}
      >
        {(labelId) => (
          <div className="text-size language-choice" role="radiogroup" aria-labelledby={labelId}>
            {DICTATION_LANGUAGES.map((language) => (
              <label
                key={language}
                className="text-size-option"
                data-selected={prefs.language === language}
              >
                <input
                  type="radio"
                  name="dictation-language"
                  checked={prefs.language === language}
                  onChange={() => setDictationPrefs({ language })}
                />
                {languageName(language)}
              </label>
            ))}
          </div>
        )}
      </SettingRow>
    </div>
  )
}
