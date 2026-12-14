/**
 * The app's languages (Russian version design 2026-12-03). Both processes build their own
 * i18next instance from these two dictionaries; English is the source and the fallback, and
 * plurals and number words come from the platform's Intl rules.
 */
import i18next, { type i18n, type TFunction } from 'i18next'
import { en, ru } from './locales'

export type Language = 'en' | 'ru'

/** Each language named in its own language, so it is recognisable whatever is chosen now. */
export const LANGUAGES: ReadonlyArray<{ id: Language; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'ru', label: 'Русский' }
]

export const isLanguage = (v: unknown): v is Language => v === 'en' || v === 'ru'

/** The dictionaries, keyed the way i18next expects (one namespace, `translation`). */
export const RESOURCES = { en: { translation: en }, ru: { translation: ru } } as const

/**
 * A ready instance in `lng`. Initialised synchronously (the dictionaries are inline), so `t`
 * works on the next line; React's binding is added by the renderer, not here.
 */
export function makeI18n(lng: Language): i18n {
  const inst = i18next.createInstance()
  void inst.init({
    lng,
    fallbackLng: 'en',
    resources: RESOURCES,
    initAsync: false,
    returnNull: false,
    // React escapes text itself, and main-process text never becomes HTML.
    interpolation: { escapeValue: false }
  })
  return inst
}

/**
 * English `t`, for core helpers that build a sentence for the screen: they take a `t` argument
 * that defaults to this, so the renderer passes its own and their English tests stay as they are.
 */
export const tEn: TFunction = makeI18n('en').t
export type { TFunction }
