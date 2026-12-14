/**
 * The app's language on the main side (Russian version design 2026-12-03, §4): his choice in
 * settings, or the Mac's language until he makes one. The main process keeps its own i18next
 * instance for the text it shows him, switched here the moment he changes the setting.
 */
import type { i18n } from 'i18next'
import { isLanguage, makeI18n, type Language } from '../../shared/i18n'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

const KEY = 'language'

/** His choice, or Russian on a Mac set to Russian (`app.getLocale()`), otherwise English. */
export function currentLanguage(settings: Settings, locale: string): Language {
  const stored = settings.get(KEY)
  if (isLanguage(stored)) return stored
  return locale.toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

/** The live language: read at each Claude call and each message, so a switch applies at once. */
export class LanguageState {
  readonly i18n: i18n
  private lng: Language
  private readonly listeners: Array<(l: Language) => void> = []

  constructor(
    private readonly settings: Settings,
    locale: string
  ) {
    this.lng = currentLanguage(settings, locale)
    this.i18n = makeI18n(this.lng)
  }

  get(): Language {
    return this.lng
  }

  set(lng: Language): Language {
    if (!isLanguage(lng)) throw new Error('Choose English or Русский.')
    this.settings.set(KEY, lng)
    this.lng = lng
    void this.i18n.changeLanguage(lng)
    for (const l of this.listeners) l(lng)
    return lng
  }

  onChange(cb: (l: Language) => void): void {
    this.listeners.push(cb)
  }
}
