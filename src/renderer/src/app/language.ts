import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { i18n } from 'i18next'
import type { Language } from '../../../shared/i18n'

/** Puts the page's language on `<html lang>`, which also picks the Russian title font. */
export function markDocumentLanguage(lng: Language): void {
  document.documentElement.lang = lng
}

/**
 * Saves the app's language and switches every screen to it at once, in place (nothing remounts,
 * so a lesson that is streaming keeps streaming). Rejects if the main process refused it.
 */
export async function chooseLanguage(inst: i18n, lng: Language): Promise<void> {
  const next = await window.lc.invoke('settings:set-language', { language: lng })
  markDocumentLanguage(next)
  await inst.changeLanguage(next)
}

/** The locale dates and numbers are written in for a language: today's English is en-GB. */
export const localeFor = (lng: string): string => (lng === 'ru' ? 'ru' : 'en-GB')

/** The current language's locale, for `toLocaleDateString` and `Intl` on screen. */
export function useLocale(): string {
  return localeFor(useTranslation().i18n.language)
}

/**
 * The style that names his own messages ("You" above each one). The stylesheet draws the label
 * with `::before`, so the word is handed to it as a CSS variable rather than written in the CSS.
 */
export function useLearnerLabel(): CSSProperties {
  const { t } = useTranslation()
  return { '--learner-label': JSON.stringify(t('lesson.learner_label')) } as CSSProperties
}
